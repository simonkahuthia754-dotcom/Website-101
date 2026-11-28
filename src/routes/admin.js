import { json, fail, readJson } from '../lib/http.js';
import * as v from '../lib/validate.js';
import { requireAdmin } from '../lib/auth.js';
import { photoJson } from './photos.js';

export async function queue(req, env) {
  await requireAdmin(env, req);
  const { results } = await env.DB.prepare(`SELECT p.*, u.username, u.display_name,
      (SELECT COUNT(*) FROM reports r WHERE r.photo_id=p.id) reports,
      (SELECT group_concat(reason, ' | ') FROM (SELECT reason FROM reports r WHERE r.photo_id=p.id LIMIT 5)) reasons
    FROM photos p JOIN users u ON u.id=p.user_id WHERE p.status='pending' ORDER BY p.created_at ASC LIMIT 100`).all();
  return json({ items: results.map(p => ({ ...photoJson(p, { withStatus: true }), reports: p.reports, reasons: p.reasons || '' })) });
}

export async function moderate(req, env, { id }) {
  await requireAdmin(env, req);
  const b = await readJson(req);
  if (!['approved', 'rejected'].includes(b.status)) fail(400, 'invalid', 'Status must be approved or rejected.');
  const r = await env.DB.prepare('UPDATE photos SET status=? WHERE id=?').bind(b.status, v.id(id)).run();
  if (!r.meta.changes) fail(404, 'not_found', 'Photo not found.');
  if (b.status === 'approved') await env.DB.prepare('DELETE FROM reports WHERE photo_id=?').bind(id).run();
  return json({ ok: true });
}

export async function ban(req, env, { username }) {
  const admin = await requireAdmin(env, req);
  const b = await readJson(req);
  const u = await env.DB.prepare('SELECT id,role FROM users WHERE username=?').bind(String(username).toLowerCase()).first();
  if (!u || u.id === admin.id || u.role === 'admin') fail(404, 'not_found', 'User not found.');
  const banned = b.banned ? 1 : 0;
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET banned=? WHERE id=?').bind(banned, u.id),
    ...(banned ? [env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(u.id)] : []),
  ]);
  return json({ ok: true, banned: !!banned });
}
