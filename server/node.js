// Runs the unchanged Cloudflare Worker on plain Node (Termux): SQLite file for D1, folder for R2, nginx in front.
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, statSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import worker from '../src/index.js';

const ROOT = new URL('..', import.meta.url).pathname, PUB = join(ROOT, 'public');
const DATA = process.env.LEMI_DATA || join(process.env.HOME || '.', 'lemi-data'), PORT = +process.env.PORT || 8787;
mkdirSync(join(DATA, 'r2'), { recursive: true });

const db = new DatabaseSync(join(DATA, 'lemi.db'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='users'").get()) db.exec(readFileSync(join(ROOT, 'migrations/0001_init.sql'), 'utf8'));
const stmt = (sql, a = []) => ({
  bind: (...x) => stmt(sql, x),
  first: async c => { const r = db.prepare(sql).get(...a); return r ? (c ? r[c] : { ...r }) : null; },
  all: async () => ({ results: db.prepare(sql).all(...a).map(r => ({ ...r })), success: true }),
  run: async () => { const r = db.prepare(sql).run(...a); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
  _x: () => db.prepare(sql).run(...a),
});
const DB = { prepare: s => stmt(s), batch: async l => { db.exec('BEGIN'); try { const o = l.map(s => s._x()); db.exec('COMMIT'); return o; } catch (e) { db.exec('ROLLBACK'); throw e; } } };

const kp = k => join(DATA, 'r2', Buffer.from(k).toString('hex'));
const BUCKET = {
  put: async (k, d) => writeFileSync(kp(k), new Uint8Array(d)),
  get: async k => { try { const b = readFileSync(kp(k)); return { body: b, size: b.length, httpEtag: '"' + statSync(kp(k)).mtimeMs + '"' }; } catch { return null; } },
  delete: async ks => { for (const k of [].concat(ks)) rmSync(kp(k), { force: true }); },
};


// Workers have a built-in edge cache; Node doesn't, so provide a small in-memory one (honours max-age, capped at 500 entries).
const cmem = new Map();
globalThis.caches = { default: {
  match: async rq => { const e = cmem.get(rq.url); if (!e || e.exp <= Date.now()) { cmem.delete(rq.url); return undefined; } return new Response(e.body, { headers: e.headers }); },
  put: async (rq, rs) => { const ttl = +(rs.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1] || 0); if (cmem.size > 500) cmem.delete(cmem.keys().next().value); cmem.set(rq.url, { body: await rs.text(), headers: { 'content-type': rs.headers.get('content-type') || 'application/json' }, exp: Date.now() + ttl * 1000 }); },
} };

const hits = new Map(); // simple fixed-window limiter: [limit, windowMs] per binding
setInterval(() => hits.clear(), 60000).unref();
const lim = max => ({ limit: async ({ key }) => { const n = (hits.get(key) || 0) + 1; hits.set(key, n); return { success: n <= max }; } });

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
const ASSETS = { fetch: async req => {
  let p = normalize(decodeURIComponent(new URL(req.url).pathname)).replace(/^(\.\.[/\\])+/, '');
  let f = join(PUB, p); if (!f.startsWith(PUB) || !existsSync(f) || statSync(f).isDirectory()) f = join(PUB, 'index.html');
  return new Response(readFileSync(f), { headers: { 'content-type': TYPES[extname(f)] || 'application/octet-stream', 'cache-control': f.includes('/assets/') ? 'public, max-age=300' : 'no-cache' } });
} };

const env = { DB, BUCKET, ASSETS, RL_AUTH: lim(10), RL_WRITE: lim(40), RL_UPLOAD: lim(6), RL_READ: lim(300),
  AUTO_APPROVE: 'false', MIN_LONG_EDGE: '1200', MAX_UPLOADS_PER_DAY: '20', REPORT_THRESHOLD: '3', TURNSTILE_SITE_KEY: '', ...process.env };
if (!env.PASSWORD_PEPPER) { console.error('Set PASSWORD_PEPPER (long random string, never change it).'); process.exit(1); }
const ctx = { waitUntil: p => p, passThroughOnException() {} };

createServer(async (rq, rs) => {
  try {
    const h = new Headers(), proto = rq.headers['x-forwarded-proto'] || 'http';
    for (const [k, v] of Object.entries(rq.headers)) if (!/^(cf-|x-forwarded-|x-real-ip)/.test(k)) h.set(k, [].concat(v).join(', '));
    h.set('cf-connecting-ip', rq.headers['x-real-ip'] || rq.socket.remoteAddress); // nginx sets x-real-ip; clients can't spoof it
    let body; if (!['GET', 'HEAD'].includes(rq.method)) { const c = []; for await (const x of rq) c.push(x); body = Buffer.concat(c); }
    const res = await worker.fetch(new Request(`${proto}://${rq.headers.host}${rq.url}`, { method: rq.method, headers: h, body/* buffered */, redirect: 'manual' }), env, ctx);
    const out = {}; res.headers.forEach((v, k) => { if (k !== 'set-cookie') out[k] = v; });
    const sc = res.headers.getSetCookie?.(); if (sc?.length) out['set-cookie'] = sc;
    rs.writeHead(res.status, out); rs.end(Buffer.from(await res.arrayBuffer())); if (res.status >= 400) console.log(rq.method, rq.url, res.status);
  } catch (e) { console.error(e); rs.writeHead(500).end('error'); }
}).listen(PORT, '127.0.0.1', () => console.log('Lemi on http://127.0.0.1:' + PORT));

setInterval(() => db.prepare('DELETE FROM sessions WHERE expires_at<?').run(Date.now()), 864e5).unref();
