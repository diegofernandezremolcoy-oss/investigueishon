import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.HUB_PORT || 4321);

const COTIZAR_ROOT = path.resolve(__dirname, '..');
const UDEC_ROOT = 'C:\\Users\\diego\\udec';
const UDEC_PANELES = path.join(UDEC_ROOT, 'Paneles y Resúmenes');
const UDEC_HERR = path.join(UDEC_PANELES, 'Herramientas');

export const CATEGORIES = {
  cotizar: { id: 'cotizar', label: 'Cotizadores y Ofertas', color: '#10b981' },
  estudio: { id: 'estudio', label: 'Estudio UdeC', color: '#3b82f6' },
  finanzas: { id: 'finanzas', label: 'Finanzas y Mercados', color: '#f59e0b' },
  ia: { id: 'ia', label: 'IA, Voz y Rutinas', color: '#a855f7' },
  productividad: { id: 'productividad', label: 'Productividad', color: '#06b6d4' },
};

// Strictly allowlisted project catalog (prevents arbitrary command execution)
const PROJECTS = [
  // ---- Cotizadores ----
  {
    id: 'cotizador-chile',
    name: 'Cotizador Chile (Ropa y Retail)',
    category: 'cotizar',
    description: 'Comparador en vivo de ropa, calzado, tecnología (SoloTodo 130+ tiendas) y supermercados con agrupación multi-tienda y alertas ntfy.',
    dir: COTIZAR_ROOT,
    entryFile: path.join(COTIZAR_ROOT, 'server.mjs'),
    launchBat: path.join(COTIZAR_ROOT, 'iniciar_cotizador.bat'),
    port: 3456,
    url: 'http://localhost:3456',
    kind: 'server',
    stack: ['Node.js', 'Scraping CL', 'JSON-LD', 'HTML/JS'],
    linksTo: ['steam-deals', 'lingocore', 'gastos'],
  },
  {
    id: 'steam-deals',
    name: 'Panel Diario de Ofertas Steam',
    category: 'cotizar',
    description: 'Escáner diario de descuentos Steam Chile (CLP) priorizados por porcentaje de descuento y reseñas positivas.',
    dir: COTIZAR_ROOT,
    entryFile: path.join(COTIZAR_ROOT, 'server.py'),
    launchBat: path.join(COTIZAR_ROOT, 'iniciar_panel.bat'),
    port: 8765,
    url: 'http://localhost:8765',
    kind: 'server',
    stack: ['Python', 'Steam CL', 'HTML/JS'],
    linksTo: ['cotizador-chile'],
  },
  // ---- Estudio UdeC + LingoCore ----
  {
    id: 'lingocore',
    name: 'LingoCore (Inglés FSRS)',
    category: 'estudio',
    description: 'Entrenador personal de inglés local-first basado en Paul Nation, FSRS v6, shadowing y LanguageTool.',
    dir: path.join(COTIZAR_ROOT, 'lingocore'),
    entryFile: path.join(COTIZAR_ROOT, 'lingocore', 'package.json'),
    launchBat: path.join(COTIZAR_ROOT, 'lingocore', 'iniciar_lingocore.bat'),
    port: 3000,
    url: 'http://localhost:3000',
    kind: 'server',
    stack: ['Next.js', 'TypeScript', 'FSRS', 'Dexie'],
    linksTo: ['panel-udec', 'cotizador-chile'],
  },
  {
    id: 'panel-udec',
    name: 'Panel de Evaluaciones UdeC',
    category: 'estudio',
    description: 'Tablero central de Ing. Civil Industrial: calendario, FSRS-5 pre-certamen, calculadora de notas, buscador difuso y guardado directo al vault.',
    dir: UDEC_PANELES,
    entryFile: path.join(UDEC_PANELES, 'Panel-Evaluaciones.html'),
    kind: 'html',
    stack: ['HTML/JS', 'FSRS', 'Obsidian'],
    linksTo: ['visor-vault', 'centro-resumenes', 'centro-guias', 'rutinas-udec', 'temporizador', 'cuaderno-errores', 'calc-financiera'],
  },
  {
    id: 'visor-vault',
    name: 'Visor del Vault UdeC',
    category: 'estudio',
    description: 'Visor offline completo de tu vault de Obsidian (notas, lienzos .canvas, código y grafo de colores).',
    dir: path.join(UDEC_ROOT, '.visor'),
    entryFile: path.join(UDEC_ROOT, 'Visor del Vault.html'),
    secondaryBat: path.join(UDEC_ROOT, '.visor', 'Actualizar visor.bat'),
    kind: 'html',
    stack: ['Python', 'Obsidian', 'HTML/JS'],
    linksTo: ['panel-udec', 'rutinas-udec'],
  },
  {
    id: 'centro-resumenes',
    name: 'Centro de Resúmenes',
    category: 'estudio',
    description: 'Índice de resúmenes HTML y quizzes interactivos de los 7 ramos del semestre.',
    dir: UDEC_PANELES,
    entryFile: path.join(UDEC_PANELES, 'Centro de Resúmenes.html'),
    kind: 'html',
    stack: ['HTML/JS', 'Obsidian'],
    linksTo: ['panel-udec', 'centro-guias'],
  },
  {
    id: 'centro-guias',
    name: 'Centro de Guías',
    category: 'estudio',
    description: 'Repositorio visual de guías resueltas y ejercicios por certamen.',
    dir: UDEC_PANELES,
    entryFile: path.join(UDEC_PANELES, 'Centro de Guías.html'),
    kind: 'html',
    stack: ['HTML/JS', 'Obsidian'],
    linksTo: ['panel-udec', 'centro-resumenes'],
  },
  {
    id: 'temporizador',
    name: 'Temporizador Pomodoro',
    category: 'estudio',
    description: 'Pomodoro de estudio con registro de horas por ramo, rachas y meta diaria.',
    dir: path.join(UDEC_HERR, 'temporizador'),
    entryFile: path.join(UDEC_HERR, 'temporizador', 'index.html'),
    kind: 'html',
    stack: ['HTML/JS', 'Productividad'],
    linksTo: ['panel-udec', 'objetivos'],
  },
  {
    id: 'cuaderno-errores',
    name: 'Cuaderno de Errores',
    category: 'estudio',
    description: 'Registro de errores frecuentes en certámenes y ejercicios con repaso por intervalos.',
    dir: path.join(UDEC_HERR, 'cuaderno-errores'),
    entryFile: path.join(UDEC_HERR, 'cuaderno-errores', 'index.html'),
    kind: 'html',
    stack: ['HTML/JS', 'FSRS'],
    linksTo: ['panel-udec', 'lingocore'],
  },
  // ---- Finanzas y Mercados ----
  {
    id: 'calc-financiera',
    name: 'Calculadora Financiera',
    category: 'finanzas',
    description: 'Cálculo paso a paso de VAN, TIR, WACC, bonos, tasas equivalentes y amortización (Finanzas e Ing. Económica).',
    dir: path.join(UDEC_HERR, 'calculadora-financiera'),
    entryFile: path.join(UDEC_HERR, 'calculadora-financiera', 'index.html'),
    kind: 'html',
    stack: ['HTML/JS', 'Finanzas'],
    linksTo: ['panel-udec', 'gastos', 'mercados'],
  },
  {
    id: 'gastos',
    name: 'Control de Gastos',
    category: 'finanzas',
    description: 'Panel de control y seguimiento mensual de gastos personales.',
    dir: path.join(UDEC_HERR, 'gastos'),
    entryFile: path.join(UDEC_HERR, 'gastos', 'index.html'),
    kind: 'html',
    stack: ['HTML/JS', 'Finanzas'],
    linksTo: ['cotizador-chile', 'calc-financiera', 'objetivos'],
  },
  {
    id: 'mercados',
    name: 'Monitor de Mercados',
    category: 'finanzas',
    description: 'Rutina Python que sincroniza indicadores y datos de mercados financieros.',
    dir: path.join(UDEC_HERR, 'mercados'),
    entryFile: path.join(UDEC_HERR, 'mercados', 'mercados_sync.py'),
    launchBat: path.join(UDEC_HERR, 'mercados', 'Actualizar Mercados.bat'),
    kind: 'script',
    stack: ['Python', 'Finanzas'],
    linksTo: ['xtb', 'calc-financiera'],
  },
  {
    id: 'xtb',
    name: 'Portafolio XTB',
    category: 'finanzas',
    description: 'Sincronizador en Python del portafolio de inversiones en XTB.',
    dir: path.join(UDEC_HERR, 'xtb'),
    entryFile: path.join(UDEC_HERR, 'xtb', 'xtb_sync.py'),
    launchBat: path.join(UDEC_HERR, 'xtb', 'Sincronizar XTB.bat'),
    kind: 'script',
    stack: ['Python', 'Finanzas'],
    linksTo: ['mercados', 'gastos'],
  },
  // ---- Productividad ----
  {
    id: 'objetivos',
    name: 'Panel de Objetivos',
    category: 'productividad',
    description: 'Seguimiento visual de metas personales y académicas.',
    dir: path.join(UDEC_HERR, 'objetivos'),
    entryFile: path.join(UDEC_HERR, 'objetivos', 'index.html'),
    kind: 'html',
    stack: ['HTML/JS', 'Productividad'],
    linksTo: ['temporizador', 'sincro'],
  },
  {
    id: 'sincro',
    name: 'SINCRO (Bienestar Acústico)',
    category: 'productividad',
    description: 'Espacio privado de bienestar acústico, relajación y autoregistro (PWA local en puerto 8791).',
    dir: path.join(UDEC_HERR, 'sincro'),
    entryFile: path.join(UDEC_HERR, 'sincro', 'servidor.py'),
    launchBat: path.join(UDEC_HERR, 'sincro', 'Abrir SINCRO.bat'),
    port: 8791,
    url: 'http://127.0.0.1:8791/',
    kind: 'server',
    stack: ['Python', 'Vite PWA', 'Audio'],
    linksTo: ['objetivos', 'spotify-tool', 'temporizador'],
  },
  {
    id: 'spotify-tool',
    name: 'Spotify Estudio',
    category: 'productividad',
    description: 'Panel/herramienta local de Spotify para acompañar sesiones de estudio.',
    dir: path.join(UDEC_HERR, 'spotify'),
    entryFile: path.join(UDEC_HERR, 'spotify', 'index.html'),
    secondaryBat: path.join(UDEC_HERR, 'spotify', 'Sincronizar Spotify.bat'),
    kind: 'html',
    stack: ['HTML/JS', 'Python', 'Audio'],
    linksTo: ['temporizador', 'sincro', 'jarvis'],
  },
  // ---- IA y Rutinas ----
  {
    id: 'jarvis',
    name: 'Jarvis (Asistente de Voz)',
    category: 'ia',
    description: 'Asistente por micrófono local con faster-whisper y voz neural que envía comandos hablados a Claude.',
    dir: path.join(UDEC_ROOT, '.jarvis'),
    entryFile: path.join(UDEC_ROOT, '.jarvis', 'escuchar.py'),
    launchBat: path.join(UDEC_ROOT, '.jarvis', 'Jarvis.bat'),
    kind: 'script',
    stack: ['Python', 'Whisper', 'Audio'],
    linksTo: ['rutinas-udec', 'panel-udec'],
  },
  {
    id: 'rutinas-udec',
    name: 'Rutinas Automáticas UdeC',
    category: 'ia',
    description: 'Automatizaciones diarias: genera ☀️ Hoy.md con FSRS, transcribe clases grabadas con faster-whisper y clasifica Descargas.',
    dir: path.join(UDEC_ROOT, '.rutinas'),
    entryFile: path.join(UDEC_ROOT, '.rutinas', 'resumen_diario.py'),
    kind: 'folder',
    stack: ['Python', 'Whisper', 'Obsidian', 'FSRS'],
    linksTo: ['panel-udec', 'visor-vault', 'jarvis'],
  },
];

function checkPortOpen(port, host = '127.0.0.1', timeoutMs = 450) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(val);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, host);
  });
}

function getGitInfo(dir) {
  try {
    if (!fs.existsSync(dir)) return null;
    const top = execFileSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
      timeout: 1500,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (!top) return null;

    const branch = execFileSync('git', ['-C', top, 'rev-parse', '--abbrev-ref', 'HEAD'], {
      encoding: 'utf8',
      timeout: 1500,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();

    let remote = '';
    try {
      remote = execFileSync('git', ['-C', top, 'remote', 'get-url', 'origin'], {
        encoding: 'utf8',
        timeout: 1500,
        stdio: ['ignore', 'pipe', 'ignore'],
      })
        .trim()
        .replace(/\.git$/, '');
    } catch {
      remote = '';
    }

    const statusOut = execFileSync('git', ['-C', top, 'status', '--short'], {
      encoding: 'utf8',
      timeout: 1500,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const dirtyCount = statusOut ? statusOut.split(/\r?\n/).length : 0;

    return {
      branch,
      githubUrl: remote.startsWith('https://github.com/') ? remote : '',
      dirtyCount,
    };
  } catch {
    return null;
  }
}

async function inspectProjects() {
  const gitCache = new Map();

  const enriched = await Promise.all(
    PROJECTS.map(async (p) => {
      const exists = fs.existsSync(p.entryFile) || fs.existsSync(p.dir);
      let mtime = null;
      try {
        const target = fs.existsSync(p.entryFile) ? p.entryFile : p.dir;
        mtime = fs.statSync(target).mtime.toISOString();
      } catch {
        mtime = null;
      }

      const running = p.port ? await checkPortOpen(p.port) : false;

      let git = null;
      if (exists) {
        if (!gitCache.has(p.dir)) gitCache.set(p.dir, getGitInfo(p.dir));
        git = gitCache.get(p.dir);
      }

      return {
        id: p.id,
        name: p.name,
        category: p.category,
        categoryLabel: CATEGORIES[p.category]?.label || p.category,
        color: CATEGORIES[p.category]?.color || '#64748b',
        description: p.description,
        dir: p.dir,
        entryFile: p.entryFile,
        kind: p.kind,
        port: p.port || null,
        url: p.url || null,
        running,
        exists,
        mtime,
        stack: p.stack || [],
        linksTo: p.linksTo || [],
        hasSecondaryBat: Boolean(p.secondaryBat && fs.existsSync(p.secondaryBat)),
        git,
      };
    })
  );

  // Build graph edges (explicit project links + shared tech links kept clean)
  const edgeSet = new Set();
  const edges = [];
  const validIds = new Set(enriched.map((p) => p.id));

  for (const p of enriched) {
    for (const target of p.linksTo) {
      if (!validIds.has(target) || target === p.id) continue;
      const key = [p.id, target].sort().join('--');
      if (!edgeSet.has(key)) {
        edgeSet.add(key);
        edges.push({ source: p.id, target, type: 'direct' });
      }
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    categories: Object.values(CATEGORIES),
    projects: enriched,
    edges,
  };
}

function launchTarget(fileOrUrl, cwd) {
  // Use PowerShell Start-Process with env vars for full Unicode support ("Resúmenes") and zero shell escaping issues
  const hasCwd = Boolean(cwd && fs.existsSync(cwd));
  const cmd = hasCwd
    ? 'Start-Process -FilePath $env:HUB_TARGET -WorkingDirectory $env:HUB_CWD'
    : 'Start-Process -FilePath $env:HUB_TARGET';
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', cmd], {
    env: {
      ...process.env,
      HUB_TARGET: fileOrUrl,
      ...(hasCwd ? { HUB_CWD: cwd } : {}),
    },
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
}

async function handleProjectAction(id, action) {
  const proj = PROJECTS.find((p) => p.id === id);
  if (!proj) throw Object.assign(new Error('Proyecto no encontrado.'), { status: 404 });

  if (action === 'folder') {
    if (!fs.existsSync(proj.dir)) throw Object.assign(new Error('La carpeta no existe.'), { status: 404 });
    const child = spawn('explorer.exe', [proj.dir], { detached: true, stdio: 'ignore' });
    child.unref();
    return { ok: true, message: `Abriendo carpeta de ${proj.name}` };
  }

  if (action === 'secondary' && proj.secondaryBat && fs.existsSync(proj.secondaryBat)) {
    launchTarget(proj.secondaryBat, path.dirname(proj.secondaryBat));
    return { ok: true, message: `Ejecutando actualización de ${proj.name}` };
  }

  if (action === 'open') {
    if (proj.kind === 'server') {
      const alreadyUp = proj.port ? await checkPortOpen(proj.port) : false;
      if (alreadyUp && proj.url) {
        launchTarget(proj.url, proj.dir);
        return { ok: true, message: `${proj.name} ya estaba activo; abriendo ${proj.url}` };
      }
      if (proj.launchBat && fs.existsSync(proj.launchBat)) {
        launchTarget(proj.launchBat, proj.dir);
        return { ok: true, message: `Iniciando ${proj.name}...` };
      }
    }

    if (proj.kind === 'html' && fs.existsSync(proj.entryFile)) {
      launchTarget(proj.entryFile, proj.dir);
      return { ok: true, message: `Abriendo ${proj.name} en el navegador` };
    }

    if (proj.kind === 'script' && proj.launchBat && fs.existsSync(proj.launchBat)) {
      launchTarget(proj.launchBat, proj.dir);
      return { ok: true, message: `Ejecutando ${proj.name}...` };
    }

    if (fs.existsSync(proj.dir)) {
      const child = spawn('explorer.exe', [proj.dir], { detached: true, stdio: 'ignore' });
      child.unref();
      return { ok: true, message: `Abriendo carpeta de ${proj.name}` };
    }

    throw Object.assign(new Error('No se encontró el archivo de entrada del proyecto.'), { status: 404 });
  }

  throw Object.assign(new Error('Acción no permitida.'), { status: 400 });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
      if (raw.length > 64_000) {
        req.destroy();
        reject(new Error('Body demasiado grande'));
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const { pathname } = url;

  try {
    if (pathname === '/api/projects' && req.method === 'GET') {
      return sendJson(res, 200, await inspectProjects());
    }

    if (pathname === '/api/action' && req.method === 'POST') {
      const body = await readBody(req);
      const result = await handleProjectAction(String(body.id || ''), String(body.action || 'open'));
      return sendJson(res, 200, result);
    }

    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const full = path.join(PUBLIC_DIR, rel);
    if (!full.startsWith(PUBLIC_DIR) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  } catch (err) {
    sendJson(res, err.status || 500, { error: err.message || 'Error interno' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n🧭 Hub Visual de Proyectos corriendo en: http://127.0.0.1:${PORT}\n`);
});
