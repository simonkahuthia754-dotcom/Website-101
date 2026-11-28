// Responses, errors, security headers, body limits, CSRF/origin checks.
export class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
export const fail = (status, code, message) => { throw new HttpError(status, code, message); };

export const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
});

const IMG_HOSTS = 'https://images.unsplash.com https://images.pexels.com https://pixabay.com https://cdn.pixabay.com';
export const CSP = [
  "default-src 'none'",
  "script-src 'self' https://challenges.cloudflare.com",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  `img-src 'self' data: blob: ${IMG_HOSTS}`,
  "connect-src 'self'",
  'frame-src https://challenges.cloudflare.com',
  "manifest-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  'upgrade-insecure-requests',
].join('; ');

const BASE = {
  'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'x-dns-prefetch-control': 'off',
};

// Media files get a locked-down sandbox CSP so a file can never run as a page.
export const MEDIA_CSP = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox";

export function secure(res, kind = 'page') {
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(BASE)) r.headers.set(k, v);
  r.headers.set('content-security-policy', kind === 'media' ? MEDIA_CSP : CSP);
  r.headers.delete('server'); r.headers.delete('x-powered-by');
  return r;
}

export async function readJson(req, max = 16384) {
  if (!(req.headers.get('content-type') || '').startsWith('application/json')) fail(415, 'bad_type', 'Send JSON.');
  const len = +req.headers.get('content-length') || 0;
  if (len > max) fail(413, 'too_large', 'Request is too large.');
  const text = await req.text();
  if (text.length > max) fail(413, 'too_large', 'Request is too large.');
  try { const v = JSON.parse(text); if (!v || typeof v !== 'object' || Array.isArray(v)) throw 0; return v; }
  catch { fail(400, 'bad_json', 'Request body is not valid JSON.'); }
}

// Every state-changing request must come from our own origin and carry our custom header
// (a cross-site form cannot set it, and a cross-site fetch would need a CORS preflight we never grant).
export function assertSameOrigin(req) {
  const url = new URL(req.url), origin = req.headers.get('origin'), site = req.headers.get('sec-fetch-site');
  if (req.headers.get('x-darkroom') !== '1') fail(403, 'csrf', 'Request blocked.');
  if (origin && origin !== url.origin) fail(403, 'csrf', 'Request blocked.');
  if (!origin && site && site !== 'same-origin') fail(403, 'csrf', 'Request blocked.');
}

export const clientIp = req => req.headers.get('cf-connecting-ip') || '0.0.0.0';

export async function rateLimit(env, binding, key) {
  const rl = env[binding];
  if (!rl?.limit) return;
  const { success } = await rl.limit({ key });
  if (!success) fail(429, 'rate_limited', 'Too many requests. Wait a minute and try again.');
}
