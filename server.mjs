// Serves the files in public/ and passes questions about a text on to the model. No dependencies.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('./public', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
const HEADERS = {
  // The page may load its own files and may only send to this server.
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000', // browsers ignore it on plain http
};

// Read once at the start: a request can only ever name a file from this list.
function load() {
  const files = new Map();
  for (const entry of readdirSync(ROOT, { recursive: true, withFileTypes: true })) {
    const type = TYPES[extname(entry.name)];
    if (!entry.isFile() || !type) continue;
    const path = join(entry.parentPath, entry.name);
    const body = readFileSync(path);
    const etag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 20)}"`;
    files.set(`/${relative(ROOT, path).split(sep).join('/')}`, { body, type, etag });
  }
  files.set('/', files.get('/index.html'));
  return files;
}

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

export function makeServer({ modelUrl = '', perMinute = 30, behindProxy = false } = {}) {
  const files = load();
  const allowed = makeLimiter(perMinute);
  return createServer((req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': Buffer.byteLength(body), ...headers });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const path = req.url.split('?')[0];
    if (path === '/api/check') {
      const json = (status, body, headers = {}) => send(status, body, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
      if (req.method !== 'POST') return json(405, '{"error":"method"}', { Allow: 'POST' });
      // Other websites cannot use the model through the browsers of their visitors.
      if (!['same-origin', undefined].includes(req.headers['sec-fetch-site']) || !req.headers['content-type']?.startsWith('application/json')) return json(403, '{"error":"origin"}');
      // The proxy adds the real address at the end; anything before it can be made up by the visitor.
      const address = (behindProxy && req.headers['x-forwarded-for']?.split(',').pop().trim()) || req.socket.remoteAddress;
      if (!allowed(address)) return json(429, '{"error":"too many"}', { 'Retry-After': '60' });
      return readBody(req).then(async (body) => {
        if (body) json(...await askModel(modelUrl, body));
        else json(413, '{"error":"too long"}', { Connection: 'close' });
      });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'Method not allowed', { Allow: 'GET, HEAD' });
    if (path === '/health') return send(200, 'ok');
    const file = files.get(path);
    if (!file) return send(404, 'Not found');
    if (req.headers['if-none-match'] === file.etag) {
      res.writeHead(304, { ...HEADERS, ETag: file.etag });
      return res.end();
    }
    return send(200, file.body, { 'Content-Type': file.type, 'Cache-Control': 'no-cache', ETag: file.etag });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8080);
  const { MODEL_URL: modelUrl, BEHIND_PROXY } = process.env;
  if (!modelUrl) console.log('MODEL_URL is not set: the scam check will say that it is not available.');
  const server = makeServer({ modelUrl, behindProxy: BEHIND_PROXY === '1' }).listen(port, () => console.log(`LoanSniff: http://localhost:${port}`));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      server.close(() => process.exit(0));
      server.closeAllConnections();
    });
  }
}
