import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { quoteCategory, loadJsonFile, saveJsonFile } from './scraper.mjs';
import { assertSafeOutboundUrl } from './http_client.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const HISTORY_FILE = path.join(DATA_DIR, 'history.json');

const PORT = Number(process.env.PORT || 3456);

const DEFAULT_CONFIG = {
  intervalMinutes: 15,
  autoRefresh: true,
  ntfyTopic: '',
  categories: [
    {
      id: 'jeans-azul-hombre',
      label: 'Jeans Azul Hombre',
      profile: 'retail',
      targetPrice: null,
      queries: ['jeans azul hombre', 'jeans hombre azul'],
      excludeKeywords: ['mujer', 'dama', 'nino', 'nina', 'infantil', 'bebe', 'kids', 'girl', 'boy', 'maternal', 'juvenil'],
      vtexStores: [
        { name: "Levi's Chile", url: 'https://www.levi.cl', query: 'jeans hombre azul' },
        { name: 'Ferouch', url: 'https://www.ferouch.cl', query: 'jeans azul' },
        { name: "O'Neill Chile", url: 'https://www.oneill.cl', query: 'jeans hombre' },
      ],
      shopifyStores: [
        { name: 'Lee Chile', url: 'https://www.leejeans.cl', query: 'jeans hombre azul' },
        { name: 'Wrangler Chile', url: 'https://www.wrangler.cl', query: 'jeans hombre azul' },
        { name: 'Lippi', url: 'https://www.lippioutdoor.com', query: 'pantalon jeans hombre' },
      ],
    },
    {
      id: 'zapatillas-calle',
      label: 'Zapatillas de Calle',
      profile: 'retail',
      targetPrice: null,
      queries: ['zapatillas urbanas', 'zapatillas de calle'],
      vtexStores: [
        { name: 'The Line', url: 'https://www.theline.cl', query: 'zapatillas urbanas' },
        { name: 'Reebok Chile', url: 'https://www.reebok.cl', query: 'zapatillas' },
      ],
      shopifyStores: [
        { name: 'Block Store', url: 'https://www.blockstore.cl', query: 'zapatillas' },
        { name: 'Lippi', url: 'https://www.lippioutdoor.com', query: 'zapatillas' },
        { name: 'Kaya Unite', url: 'https://www.kayaunite.com', query: 'zapatillas' },
      ],
    },
  ],
};

let state = loadJsonFile(STATE_FILE, {
  config: DEFAULT_CONFIG,
  lastUpdatedAt: null,
  results: {},
});

// Ensure config defaults exist
state.config = { ...DEFAULT_CONFIG, ...(state.config || {}) };
if (!Array.isArray(state.config.categories) || !state.config.categories.length) {
  state.config.categories = DEFAULT_CONFIG.categories;
}

let history = loadJsonFile(HISTORY_FILE, {});
let isRefreshing = false;
let nextRefreshAt = null;
let refreshTimer = null;
const lastAlertedPrice = new Map();

async function maybeSendNtfyAlert(cat, res) {
  const topic = String(state.config.ntfyTopic || '').trim();
  const target = Number(cat.targetPrice || 0);
  const cheapest = res?.stats?.cheapestItem;
  if (!topic || !/^[a-zA-Z0-9_-]{3,64}$/.test(topic) || !target || !cheapest) return;
  if (cheapest.price > target) return;

  const prev = lastAlertedPrice.get(cat.id);
  if (prev !== undefined && cheapest.price >= prev) return;
  lastAlertedPrice.set(cat.id, cheapest.price);

  try {
    await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
      method: 'POST',
      headers: {
        Title: `Meta alcanzada: ${cat.label} a $${cheapest.price.toLocaleString('es-CL')}`,
        Priority: 'high',
        Tags: 'shopping,money_with_wings',
        Click: cheapest.url,
      },
      body: `${cheapest.title} en ${cheapest.store} bajó a $${cheapest.price.toLocaleString('es-CL')} (meta: $${target.toLocaleString('es-CL')}).`,
      signal: AbortSignal.timeout(6000),
    });
  } catch (err) {
    console.warn(`[ntfy] No se pudo enviar alerta: ${err.message}`);
  }
}

async function refreshAll(reason = 'auto') {
  if (isRefreshing) return;
  isRefreshing = true;
  console.log(`[${new Date().toLocaleTimeString('es-CL')}] Actualizando cotizaciones (${reason})...`);

  try {
    const updatedResults = {};
    for (const cat of state.config.categories) {
      try {
        const res = await quoteCategory(cat);
        updatedResults[cat.id] = res;
        await maybeSendNtfyAlert(cat, res);

        // Append history point (keep last 48 snapshots per category)
        if (!Array.isArray(history[cat.id])) history[cat.id] = [];
        if (res.stats.count > 0) {
          history[cat.id].push({
            at: res.updatedAt,
            minPrice: res.stats.minPrice,
            avgPrice: res.stats.avgPrice,
            medianPrice: res.stats.medianPrice,
            count: res.stats.count,
          });
          if (history[cat.id].length > 48) {
            history[cat.id] = history[cat.id].slice(-48);
          }
        }
      } catch (err) {
        console.error(`Error cotizando "${cat.label}":`, err.message);
        if (state.results[cat.id]) {
          updatedResults[cat.id] = state.results[cat.id];
        }
      }
    }

    state.results = updatedResults;
    state.lastUpdatedAt = new Date().toISOString();
    saveJsonFile(STATE_FILE, state);
    saveJsonFile(HISTORY_FILE, history);
    console.log(
      `[${new Date().toLocaleTimeString('es-CL')}] Cotizaciones actualizadas: ` +
        Object.values(updatedResults)
          .map((r) => `${r.label} (${r.stats.count} productos, min $${(r.stats.minPrice || 0).toLocaleString('es-CL')})`)
          .join(' | ')
    );
  } finally {
    isRefreshing = false;
    scheduleNextRefresh();
  }
}

function scheduleNextRefresh() {
  if (refreshTimer) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
  if (!state.config.autoRefresh) {
    nextRefreshAt = null;
    return;
  }
  const ms = Math.max(1, Number(state.config.intervalMinutes || 15)) * 60 * 1000;
  nextRefreshAt = new Date(Date.now() + ms).toISOString();
  refreshTimer = setTimeout(() => {
    refreshAll('programado');
  }, ms);
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        req.destroy();
        reject(new Error('Body too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const fullPath = path.join(PUBLIC_DIR, rel);
  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const ext = path.extname(fullPath);
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(fullPath).pipe(res);
}

function slugify(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `prod-${Date.now()}`;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const { pathname } = url;

  try {
    if (pathname === '/api/quotes' && req.method === 'GET') {
      return sendJson(res, 200, {
        config: state.config,
        lastUpdatedAt: state.lastUpdatedAt,
        nextRefreshAt,
        isRefreshing,
        results: state.results,
        history,
      });
    }

    if (pathname === '/api/refresh' && req.method === 'POST') {
      await refreshAll('manual');
      return sendJson(res, 200, {
        ok: true,
        lastUpdatedAt: state.lastUpdatedAt,
        nextRefreshAt,
        results: state.results,
        history,
      });
    }

    if (pathname === '/api/config' && req.method === 'POST') {
      const body = await readBody(req);
      if (typeof body.intervalMinutes === 'number' && body.intervalMinutes >= 1 && body.intervalMinutes <= 1440) {
        state.config.intervalMinutes = Math.round(body.intervalMinutes);
      }
      if (typeof body.autoRefresh === 'boolean') {
        state.config.autoRefresh = body.autoRefresh;
      }
      if (typeof body.ntfyTopic === 'string') {
        const cleanTopic = body.ntfyTopic.trim();
        if (cleanTopic && !/^[a-zA-Z0-9_-]{3,64}$/.test(cleanTopic)) {
          return sendJson(res, 400, { error: 'El tópico ntfy solo admite letras, números, guiones y guion bajo (3-64 caracteres).' });
        }
        state.config.ntfyTopic = cleanTopic;
      }
      saveJsonFile(STATE_FILE, state);
      scheduleNextRefresh();
      return sendJson(res, 200, { ok: true, config: state.config, nextRefreshAt });
    }

    if (pathname === '/api/categories' && req.method === 'POST') {
      const body = await readBody(req);
      const label = String(body.label || '').trim();
      if (!label) return sendJson(res, 400, { error: 'Ingresa un nombre de producto.' });

      const queries = Array.isArray(body.queries) && body.queries.length
        ? body.queries.map((q) => String(q).trim()).filter(Boolean)
        : [label];

      const id = slugify(label);
      if (state.config.categories.some((c) => c.id === id)) {
        return sendJson(res, 409, { error: 'Ese producto ya está en el panel.' });
      }

      const allowedProfiles = new Set(['auto', 'retail', 'tech', 'supermarket', 'all']);
      const profile = allowedProfiles.has(body.profile) ? body.profile : 'auto';

      const customStores = [];
      const rawCustomUrl = String(body.customUrl || '').trim();
      if (rawCustomUrl) {
        const probeUrl = rawCustomUrl.replace(/\{q\}/g, 'test');
        try {
          const parsed = assertSafeOutboundUrl(probeUrl);
          customStores.push({
            name: String(body.customStoreName || '').trim() || parsed.hostname.replace(/^www\./, ''),
            url: rawCustomUrl,
          });
        } catch (err) {
          return sendJson(res, 400, { error: `URL personalizada bloqueada por seguridad: ${err.message}` });
        }
      }

      const targetPrice =
        body.targetPrice && Number(body.targetPrice) > 0 ? Math.round(Number(body.targetPrice)) : null;

      const newCat = {
        id,
        label,
        queries,
        profile,
        targetPrice,
        ...(customStores.length ? { customStores } : {}),
      };
      state.config.categories.push(newCat);
      saveJsonFile(STATE_FILE, state);

      const quoted = await quoteCategory(newCat);
      state.results[id] = quoted;
      if (!Array.isArray(history[id])) history[id] = [];
      if (quoted.stats.count > 0) {
        history[id].push({
          at: quoted.updatedAt,
          minPrice: quoted.stats.minPrice,
          avgPrice: quoted.stats.avgPrice,
          medianPrice: quoted.stats.medianPrice,
          count: quoted.stats.count,
        });
      }
      state.lastUpdatedAt = new Date().toISOString();
      saveJsonFile(STATE_FILE, state);
      saveJsonFile(HISTORY_FILE, history);

      return sendJson(res, 201, { ok: true, category: newCat, result: quoted });
    }

    if (pathname.startsWith('/api/categories/') && pathname.endsWith('/target') && req.method === 'POST') {
      const id = decodeURIComponent(pathname.replace('/api/categories/', '').replace(/\/target$/, ''));
      const cat = state.config.categories.find((c) => c.id === id);
      if (!cat) return sendJson(res, 404, { error: 'Categoría no encontrada.' });
      const body = await readBody(req);
      const val = Number(body.targetPrice || 0);
      cat.targetPrice = val > 0 ? Math.round(val) : null;
      lastAlertedPrice.delete(cat.id);
      saveJsonFile(STATE_FILE, state);
      if (state.results[id]) await maybeSendNtfyAlert(cat, state.results[id]);
      return sendJson(res, 200, { ok: true, category: cat });
    }

    if (pathname.startsWith('/api/categories/') && req.method === 'DELETE') {
      const id = decodeURIComponent(pathname.replace('/api/categories/', ''));
      if (state.config.categories.length <= 1) {
        return sendJson(res, 400, { error: 'Debe quedar al menos un producto monitoreado.' });
      }
      state.config.categories = state.config.categories.filter((c) => c.id !== id);
      delete state.results[id];
      saveJsonFile(STATE_FILE, state);
      return sendJson(res, 200, { ok: true });
    }

    return serveStatic(req, res, pathname);
  } catch (err) {
    console.error('API Error:', err);
    return sendJson(res, 500, { error: err.message || 'Error interno del servidor' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n🚀 Panel de Cotizaciones Chile corriendo en: http://localhost:${PORT}\n`);
  // Fetch initial data on startup if empty or older than 5 minutes
  const ageMs = state.lastUpdatedAt ? Date.now() - new Date(state.lastUpdatedAt).getTime() : Infinity;
  if (!Object.keys(state.results).length || ageMs > 5 * 60 * 1000) {
    refreshAll('inicio');
  } else {
    scheduleNextRefresh();
  }
});
