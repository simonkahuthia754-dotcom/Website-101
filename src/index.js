// Darkroom — Cloudflare Worker entry. Every request (API, media, static assets) passes through here,
// so security headers, CSRF checks and error handling are applied uniformly.
import { json, fail, secure, HttpError, assertSameOrigin, rateLimit, clientIp } from './lib/http.js';
import { CATEGORIES, text, int } from './lib/validate.js';
import * as account from './routes/account.js';
import * as photos from './routes/photos.js';
import * as admin from './routes/admin.js';
import { search, cover, enabled, unsplashDownload } from './providers.js';

const routes = [];
const on = (method, path, handler) => routes.push({ method, re: new RegExp('^' + path.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), handler });

on('GET', '/api/config', (req, env) => json({
  turnstileSiteKey: env.TURNSTILE_SITE_KEY || null, providers: enabled(env), categories: CATEGORIES,
  autoApprove: env.AUTO_APPROVE === 'true', minLongEdge: +env.MIN_LONG_EDGE || 1200,
}, 200, { 'cache-control': 'public, max-age=300' }));
on('POST', '/api/auth/register', account.register);
on('POST', '/api/auth/login', account.login);
on('POST', '/api/auth/logout', account.logout);
on('GET', '/api/me', account.me);
on('PATCH', '/api/me', account.updateMe);
on('POST', '/api/me/password', account.changePassword);
on('DELETE', '/api/me', account.deleteMe);

on('GET', '/api/photos', photos.list);
on('POST', '/api/photos', photos.create);
on('GET', '/api/photos/:id', photos.get);
on('DELETE', '/api/photos/:id', photos.remove);
on('POST', '/api/photos/:id/like', photos.like);
on('POST', '/api/photos/:id/report', photos.report);
on('GET', '/api/users/:username', photos.profile);
on('GET', '/media/:size/:id', photos.media);

on('GET', '/api/discover', async (req, env, _, ctx) => {
  await rateLimit(env, 'RL_READ', 'disc:' + clientIp(req));
  const s = new URL(req.url).searchParams;
  const source = ['all', 'unsplash', 'pexels', 'pixabay'].includes(s.get('source')) ? s.get('source') : 'all';
  const orientation = ['landscape', 'portrait', 'squarish'].includes(s.get('orientation')) ? s.get('orientation') : '';
  const q = text(s.get('q') || '', { max: 80, field: 'Search' });
  return json(await search(env, ctx, { q, page: int(s.get('page'), { min: 1, max: 30, def: 1 }), source, orientation }), 200, { 'cache-control': 'public, max-age=300' });
});
on('GET', '/api/cover', async (req, env, _, ctx) => json({ cover: await cover(env, ctx) }, 200, { 'cache-control': 'public, max-age=600' }));
on('POST', '/api/discover/unsplash/:id/download', async (req, env, { id }) => {
  await rateLimit(env, 'RL_WRITE', 'udl:' + clientIp(req));
  const url = await unsplashDownload(env, id);
  if (!url) fail(404, 'not_found', 'Download link unavailable.');
  return json({ url });
});

on('GET', '/api/admin/queue', admin.queue);
on('POST', '/api/admin/photos/:id', admin.moderate);
on('POST', '/api/admin/users/:username/ban', admin.ban);

async function handle(req, env, ctx) {
  const url = new URL(req.url);
  if (url.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(url.hostname)) { url.protocol = 'https:'; return Response.redirect(url.href, 301); }
  const isApi = url.pathname.startsWith('/api/') || url.pathname.startsWith('/media/');
  if (!isApi) {
    if (!['GET', 'HEAD'].includes(req.method)) return new Response('Method not allowed', { status: 405 });
    return env.ASSETS.fetch(req); // static front end (SPA fallback configured in wrangler.jsonc)
  }
  const method = req.method === 'HEAD' ? 'GET' : req.method;
  for (const r of routes) {
    const m = url.pathname.match(r.re);
    if (!m) continue;
    if (r.method !== method) continue;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) assertSameOrigin(req);
    const params = Object.fromEntries(Object.entries(m.groups || {}).map(([k, x]) => [k, decodeURIComponent(x)]));
    return r.handler(req, env, params, ctx);
  }
  if (routes.some(r => r.re.test(url.pathname))) fail(405, 'method', 'Method not allowed.');
  fail(404, 'not_found', 'Not found.');
}

export default {
  async fetch(req, env, ctx) {
    let res;
    try { res = await handle(req, env, ctx); }
    catch (e) {
      if (e instanceof HttpError) res = json({ error: { code: e.code, message: e.message } }, e.status);
      else { console.error('unhandled', e?.stack || e); res = json({ error: { code: 'server', message: 'Something went wrong on our side. Try again.' } }, 500); }
    }
    return res.headers.get('content-security-policy') ? res : secure(res);
  },
  // Daily cron: purge expired sessions.
  async scheduled(_, env) { await env.DB.prepare('DELETE FROM sessions WHERE expires_at<?').bind(Date.now()).run(); },
};
