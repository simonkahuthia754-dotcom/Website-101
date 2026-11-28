// In-process stand-ins for D1 (real SQLite via node:sqlite), R2, rate limits and static assets,
// so the real Worker code runs end to end in `npm test` without network or wrangler.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

export function makeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON;');
  db.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async col => { const r = db.prepare(sql).get(...args); return r ? (col ? r[col] : { ...r }) : null; },
    all: async () => ({ results: db.prepare(sql).all(...args).map(r => ({ ...r })), success: true }),
    run: async () => { const r = db.prepare(sql).run(...args); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
    _exec: () => db.prepare(sql).run(...args),
  });
  return { prepare: sql => stmt(sql), batch: async list => { db.exec('BEGIN'); try { const out = list.map(s => s._exec()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } }, raw: db };
}

export function makeR2() {
  const m = new Map();
  return {
    m,
    put: async (k, data, o) => { m.set(k, { data: new Uint8Array(data), meta: o }); },
    get: async k => { const v = m.get(k); return v ? { body: v.data, size: v.data.length, httpEtag: '"e"' } : null; },
    delete: async ks => { for (const k of [].concat(ks)) m.delete(k); },
  };
}

export const makeLimiter = (limit = 1e9) => { const c = new Map(); return { limit: async ({ key }) => { const n = (c.get(key) || 0) + 1; c.set(key, n); return { success: n <= limit }; } }; };

export function makeEnv(over = {}) {
  return {
    DB: makeD1(), BUCKET: makeR2(),
    ASSETS: { fetch: async () => new Response('<!doctype html><title>Darkroom</title>', { headers: { 'content-type': 'text/html' } }) },
    RL_AUTH: makeLimiter(), RL_WRITE: makeLimiter(), RL_UPLOAD: makeLimiter(), RL_READ: makeLimiter(),
    AUTO_APPROVE: 'true', MIN_LONG_EDGE: '1200', PASSWORD_PEPPER: 'test-pepper', ...over,
  };
}

export const ctx = { waitUntil: p => p, passThroughOnException() {} };
const ORIGIN = 'https://darkroom.test';
export function client(worker, env) {
  let cookie = '';
  const call = async (method, path, { body, form, headers = {}, raw } = {}) => {
    const h = { 'x-darkroom': '1', origin: ORIGIN, 'cf-connecting-ip': '1.2.3.4', ...headers };
    if (cookie) h.cookie = cookie;
    let payload;
    if (form) { const r = new Request(ORIGIN, { method: 'POST', body: form }); payload = await r.arrayBuffer(); h['content-type'] = r.headers.get('content-type'); h['content-length'] = String(payload.byteLength); }
    else if (body !== undefined) { payload = JSON.stringify(body); h['content-type'] = 'application/json'; h['content-length'] = String(Buffer.byteLength(payload)); }
    const res = await worker.fetch(new Request(ORIGIN + path, { method, headers: h, body: payload }), env, ctx);
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
    if (raw) return res;
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  };
  return { call, get cookie() { return cookie; }, set cookie(v) { cookie = v; } };
}
