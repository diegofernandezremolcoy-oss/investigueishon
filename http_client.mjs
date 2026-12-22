import dns from 'node:dns';
import net from 'node:net';

// Avoid dual-stack IPv6 connection timeouts on Windows ISPs without IPv6 routing
try {
  dns.setDefaultResultOrder('ipv4first');
} catch {
  // Ignore on older runtimes
}

const MAX_RESPONSE_BYTES = 8 * 1024 * 1024; // 8 MB safety ceiling against memory exhaustion
const MAX_REDIRECTS = 4;
const MAX_CONCURRENT_REQUESTS = 6;

const BROWSER_PROFILES = [
  {
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    chUa: '"Chromium";v="134", "Not:A-Brand";v="24", "Google Chrome";v="134"',
    platform: '"Windows"',
  },
  {
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36 Edg/133.0.0.0',
    chUa: '"Not(A:Brand";v="99", "Microsoft Edge";v="133", "Chromium";v="133"',
    platform: '"Windows"',
  },
];

// Lightweight in-memory session cookie jar scoped by hostname (never persisted to disk)
const sessionCookies = new Map();

/**
 * Check if an IPv4 or IPv6 literal belongs to loopback, private, link-local,
 * unspecified (0.0.0.0), or cloud-metadata ranges (mitigates CVE-2026-144579 / CVE-2026-46497 SSRF patterns).
 */
export function isPrivateOrReservedIp(ip) {
  const clean = String(ip || '').trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (!clean) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (clean.startsWith('::ffff:')) {
    const tail = clean.slice(7);
    if (net.isIPv4(tail)) return isPrivateOrReservedIp(tail);
    const hexMatch = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      return isPrivateOrReservedIp(ipv4);
    }
  }

  if (net.isIPv4(clean)) {
    const [a, b] = clean.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true; // 0.0.0.0/8, 10.0.0.0/8, 127.0.0.0/8
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  if (net.isIPv6(clean)) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // Unique local fc00::/7
    if (/^fe[89ab]/.test(clean)) return true; // Link-local fe80::/10
    if (clean.startsWith('ff')) return true; // Multicast
    return false;
  }

  return false;
}

/**
 * Validate that an outbound URL uses HTTPS/HTTP and does not target local/private hosts.
 */
export function assertSafeOutboundUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl));
  } catch {
    throw new Error('URL inválida');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Protocolo no permitido: ${parsed.protocol}`);
  }

  if (parsed.username || parsed.password) {
    throw new Error('No se permiten credenciales incrustadas en URL');
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^\d+$/.test(host) // Decimal IP obfuscation (e.g. 2130706433)
  ) {
    throw new Error(`Host local o reservado bloqueado: ${host}`);
  }

  if (net.isIP(host) && isPrivateOrReservedIp(host)) {
    throw new Error(`IP privada o reservada bloqueada: ${host}`);
  }

  return parsed;
}

/**
 * Sanitize external product/image URLs extracted from untrusted HTML/JSON-LD
 * to prevent javascript:/data: XSS (CVE-2018-3773 class).
 */
export function sanitizeExternalUrl(rawUrl, baseUrl = '') {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  const candidate = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  try {
    const resolved = baseUrl ? new URL(candidate, baseUrl) : new URL(candidate);
    if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') return '';
    const host = resolved.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!host || host === 'localhost' || (net.isIP(host) && isPrivateOrReservedIp(host))) return '';
    return resolved.toString();
  } catch {
    return '';
  }
}

// Simple concurrency limiter (Crawlee-inspired polite crawling queue)
let activeCount = 0;
const waitQueue = [];

function acquireSlot() {
  if (activeCount < MAX_CONCURRENT_REQUESTS) {
    activeCount += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => waitQueue.push(resolve));
}

function releaseSlot() {
  activeCount = Math.max(0, activeCount - 1);
  const next = waitQueue.shift();
  if (next) {
    activeCount += 1;
    next();
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function captureCookies(hostname, headers) {
  const setCookies = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  if (!setCookies.length) return;
  const jar = sessionCookies.get(hostname) || new Map();
  for (const raw of setCookies) {
    const firstPart = String(raw).split(';')[0];
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0) {
      const k = firstPart.slice(0, eqIdx).trim();
      const v = firstPart.slice(eqIdx + 1).trim();
      if (k && v && k.length < 80 && v.length < 1024) jar.set(k, v);
    }
  }
  // Cap cookie jar size
  if (sessionCookies.size > 60) {
    const oldest = sessionCookies.keys().next().value;
    sessionCookies.delete(oldest);
  }
  sessionCookies.set(hostname, jar);
}

function formatCookieHeader(hostname) {
  const jar = sessionCookies.get(hostname);
  if (!jar || !jar.size) return '';
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

export function isWafChallenge(status, bodySnippet = '') {
  if (status !== 403 && status !== 503) return false;
  return /cf-chl|cloudflare|Just a moment|Attention Required|Access Denied|_incapsula_resource/i.test(
    bodySnippet.slice(0, 4096)
  );
}

async function readBoundedText(res, maxBytes = MAX_RESPONSE_BYTES) {
  if (!res.body) return res.text();
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let received = 0;
  let out = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel();
      throw new Error(`Respuesta excede límite seguro (${Math.round(maxBytes / 1024 / 1024)} MB)`);
    }
    out += decoder.decode(value, { stream: true });
  }
  out += decoder.decode();
  return out;
}

/**
 * Resilient HTTP fetch with browser client-hints, safe manual redirect checking,
 * session cookie persistence, bounded concurrency, and retry with jitter.
 */
export async function resilientFetchText(rawUrl, options = {}) {
  const {
    accept = 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    timeoutMs = 14000,
    retries = 2,
    headers: extraHeaders = {},
    allowStatus = [],
  } = options;

  let lastErr = null;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const profile = BROWSER_PROFILES[attempt % BROWSER_PROFILES.length];
    await acquireSlot();

    try {
      let currentUrl = assertSafeOutboundUrl(rawUrl).toString();
      let res = null;

      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        const parsed = assertSafeOutboundUrl(currentUrl);
        const cookieHeader = formatCookieHeader(parsed.hostname);

        const reqHeaders = {
          'User-Agent': profile.ua,
          'Accept-Language': 'es-CL,es;q=0.9,en-US;q=0.7,en;q=0.6',
          Accept: accept,
          'Sec-Ch-Ua': profile.chUa,
          'Sec-Ch-Ua-Mobile': '?0',
          'Sec-Ch-Ua-Platform': profile.platform,
          'Sec-Fetch-Dest': accept.includes('json') ? 'empty' : 'document',
          'Sec-Fetch-Mode': accept.includes('json') ? 'cors' : 'navigate',
          'Sec-Fetch-Site': 'none',
          ...(cookieHeader ? { Cookie: cookieHeader } : {}),
          ...extraHeaders,
        };

        res = await fetch(currentUrl, {
          method: 'GET',
          headers: reqHeaders,
          redirect: 'manual', // Manual redirect handling prevents SSRF redirect bypasses
          signal: AbortSignal.timeout(timeoutMs),
        });

        captureCookies(parsed.hostname, res.headers);

        if ([301, 302, 303, 307, 308].includes(res.status)) {
          const loc = res.headers.get('location');
          if (!loc) break;
          currentUrl = assertSafeOutboundUrl(new URL(loc, currentUrl).toString()).toString();
          continue;
        }
        break;
      }

      const text = await readBoundedText(res);

      if (res.ok || allowStatus.includes(res.status)) {
        return { status: res.status, text, url: currentUrl };
      }

      // Fast-fail on strict WAF/Cloudflare challenge rather than hammering the store
      if (isWafChallenge(res.status, text)) {
        throw Object.assign(new Error(`Protección anti-bot activa (HTTP ${res.status})`), { noRetry: true });
      }

      const retryable = [408, 425, 429, 500, 502, 503, 504].includes(res.status);
      if (!retryable) {
        throw Object.assign(new Error(`HTTP ${res.status}`), { noRetry: true });
      }

      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
      if (err?.noRetry) break;
    } finally {
      releaseSlot();
    }

    if (attempt < retries) {
      const jitter = Math.floor(Math.random() * 350);
      await sleep(450 * 2 ** attempt + jitter);
    }
  }

  throw lastErr || new Error('Fallo de conexión');
}

export async function resilientFetchJson(rawUrl, options = {}) {
  const { text, status, url } = await resilientFetchText(rawUrl, {
    ...options,
    accept: 'application/json, text/plain, */*',
  });
  return { status, url, data: JSON.parse(text) };
}
