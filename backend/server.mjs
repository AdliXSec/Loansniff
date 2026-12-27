// The API of LoanSniff: takes questions about a text from the page and passes them on to the model. No dependencies.
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000', // browsers ignore it on plain http
};

const MAX_BODY = 48_000;
const MODEL_TIMEOUT = 60_000;

/** At most `limit` questions a minute from one address. */
function makeLimiter(limit) {
  let seen = new Map();
  let until = 0;
  return (address) => {
    if (Date.now() > until || seen.size > 10_000) {
      seen = new Map();
      until = Date.now() + 60_000;
    }
    const count = (seen.get(address) ?? 0) + 1;
    seen.set(address, count);
    return count <= limit;
  };
}

/** The body of a request, or null if it is too long or breaks off. */
function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY) chunks.push(chunk);
      else resolve(null);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', () => resolve(null));
    req.on('close', () => resolve(null));
  });
}

/** Asks the model. Gives [status, JSON text]; what was asked is never logged. */
async function askModel(modelUrl, body) {
  if (!modelUrl) return [503, '{"error":"no model"}'];
  try {
    const answer = await fetch(`${modelUrl}/check`, { method: 'POST', body, headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(MODEL_TIMEOUT) });
    const text = await answer.text();
    if (answer.ok) return [200, text];
    return answer.status === 503 ? [503, '{"error":"busy"}'] : [400, '{"error":"bad request"}'];
  } catch {
    return [503, '{"error":"no model"}'];
  }
}

/** `origins`: the addresses of the page, such as https://loansniff.vercel.app. Browsers on other sites are refused. */
export function makeServer({ modelUrl = '', origins = [], perMinute = 30, behindProxy = false } = {}) {
  const allowed = makeLimiter(perMinute);
  return createServer((req, res) => {
    const origin = req.headers.origin;
    const known = origins.includes(origin);
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { ...HEADERS, Vary: 'Origin', ...(known && { 'Access-Control-Allow-Origin': origin }), 'Content-Length': Buffer.byteLength(body), ...headers });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const path = req.url.split('?')[0];
    if (path === '/health' || path === '/') {
      return ['GET', 'HEAD'].includes(req.method) ? send(200, '{"service":"LoanSniff API","ok":true}') : send(405, '{"error":"method"}', { Allow: 'GET, HEAD' });
    }
    if (path !== '/api/check') return send(404, '{"error":"not found"}');
    if (origin && !known) return send(403, '{"error":"origin"}');
    // The browser asks first whether the page may send JSON to another address.
    if (req.method === 'OPTIONS') return send(204, '', { 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' });
    if (req.method !== 'POST') return send(405, '{"error":"method"}', { Allow: 'POST, OPTIONS' });
    if (!req.headers['content-type']?.startsWith('application/json')) return send(415, '{"error":"type"}');
    // The proxy adds the real address at the end; anything before it can be made up by the visitor.
    const address = (behindProxy && req.headers['x-forwarded-for']?.split(',').pop().trim()) || req.socket.remoteAddress;
    if (!allowed(address)) return send(429, '{"error":"too many"}', { 'Retry-After': '60' });
    return readBody(req).then(async (body) => {
      if (body) send(...await askModel(modelUrl, body));
      else send(413, '{"error":"too long"}', { Connection: 'close' });
    });
  });
}

/** "https://a.app, https://b.app/" as a list of origins. */
export const readOrigins = (text = '') => text.split(',').map((x) => x.trim().replace(/\/+$/, '')).filter(Boolean);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8080);
  const { MODEL_URL: modelUrl, BEHIND_PROXY, ALLOWED_ORIGINS } = process.env;
  const origins = readOrigins(ALLOWED_ORIGINS || 'http://localhost:5173'); // the page during development
  if (!modelUrl) console.log('MODEL_URL is not set: the scam check will say that it is not available.');
  const server = makeServer({ modelUrl, origins, behindProxy: BEHIND_PROXY === '1' }).listen(port, () => console.log(`LoanSniff API: http://localhost:${port}, for the page on ${origins.join(' and ')}`));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      server.close(() => process.exit(0));
      server.closeAllConnections();
    });
  }
}
