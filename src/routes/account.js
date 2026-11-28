import { json, fail, readJson, rateLimit, clientIp } from '../lib/http.js';
import * as v from '../lib/validate.js';
import { hashPassword, verifyPassword, burnTime, createSession, clearCookie, readToken, sha256, requireUser, currentUser, verifyTurnstile } from '../lib/auth.js';

const LOCK_AFTER = 8, LOCK_MS = 15 * 60e3;
const meJson = u => ({ id: u.id, username: u.username, displayName: u.display_name, bio: u.bio, role: u.role });

export async function register(req, env) {
  await rateLimit(env, 'RL_AUTH', 'reg:' + clientIp(req));
  const b = await readJson(req);
  await verifyTurnstile(env, req, b.turnstile);
  const username = v.username(b.username);
  const displayName = v.text(b.displayName || username, { max: 40, min: 1, field: 'Name' });
  const pw = v.password(b.password, username);
  if (await env.DB.prepare('SELECT 1 FROM users WHERE username=?').bind(username).first()) fail(409, 'taken', 'That username is taken.');
  const { hash, salt, iter } = await hashPassword(env, pw);
  const id = v.newId();
  try {
    await env.DB.prepare('INSERT INTO users (id,username,display_name,pw_hash,pw_salt,pw_iter,created_at) VALUES (?,?,?,?,?,?,?)')
      .bind(id, username, displayName, hash, salt, iter, Date.now()).run();
  } catch { fail(409, 'taken', 'That username is taken.'); }
  const cookie = await createSession(env, req, id);
  return json({ user: { id, username, displayName, bio: '', role: 'user' } }, 201, { 'set-cookie': cookie });
}

export async function login(req, env) {
  await rateLimit(env, 'RL_AUTH', 'login:' + clientIp(req));
  const b = await readJson(req);
  await verifyTurnstile(env, req, b.turnstile);
  const pw = typeof b.password === 'string' ? b.password.slice(0, 128) : '';
  const name = typeof b.username === 'string' ? b.username.trim().toLowerCase().slice(0, 24) : '';
  const u = name && await env.DB.prepare('SELECT * FROM users WHERE username=?').bind(name).first();
  const generic = () => fail(401, 'bad_login', 'Username or password is wrong.');
  if (!u) { await burnTime(env, pw); generic(); }
  if (u.locked_until > Date.now()) { await burnTime(env, pw); fail(429, 'locked', 'Too many failed attempts. Try again in 15 minutes.'); }
  if (!(await verifyPassword(env, pw, u))) {
    const n = u.failed_logins + 1;
    await env.DB.prepare('UPDATE users SET failed_logins=?, locked_until=? WHERE id=?').bind(n >= LOCK_AFTER ? 0 : n, n >= LOCK_AFTER ? Date.now() + LOCK_MS : 0, u.id).run();
    generic();
  }
  if (u.banned) fail(403, 'banned', 'This account has been suspended.');
  await env.DB.prepare('UPDATE users SET failed_logins=0, locked_until=0 WHERE id=?').bind(u.id).run();
  return json({ user: meJson(u) }, 200, { 'set-cookie': await createSession(env, req, u.id) });
}

export async function logout(req, env) {
  const t = readToken(req);
  if (t) await env.DB.prepare('DELETE FROM sessions WHERE id=?').bind(await sha256(t)).run();
  return json({ ok: true }, 200, { 'set-cookie': clearCookie });
}

export async function me(req, env) {
  const u = await currentUser(env, req);
  return json({ user: u ? meJson(u) : null });
}

export async function updateMe(req, env) {
  const u = await requireUser(env, req);
  await rateLimit(env, 'RL_WRITE', 'me:' + u.id);
  const b = await readJson(req);
  const displayName = v.text(b.displayName ?? u.display_name, { max: 40, min: 1, field: 'Name' });
  const bio = v.text(b.bio ?? u.bio, { max: 280, multiline: true, field: 'Bio' });
  await env.DB.prepare('UPDATE users SET display_name=?, bio=? WHERE id=?').bind(displayName, bio, u.id).run();
  return json({ user: { ...meJson(u), displayName, bio } });
}

export async function changePassword(req, env) {
  const u = await requireUser(env, req);
  await rateLimit(env, 'RL_AUTH', 'pw:' + u.id);
  const b = await readJson(req);
  const row = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(u.id).first();
  if (!(await verifyPassword(env, String(b.current || '').slice(0, 128), row))) fail(401, 'bad_login', 'Current password is wrong.');
  const { hash, salt, iter } = await hashPassword(env, v.password(b.next, u.username));
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET pw_hash=?, pw_salt=?, pw_iter=? WHERE id=?').bind(hash, salt, iter, u.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(u.id), // sign out everywhere
  ]);
  return json({ ok: true }, 200, { 'set-cookie': await createSession(env, req, u.id) });
}

export async function deleteMe(req, env) {
  const u = await requireUser(env, req);
  await rateLimit(env, 'RL_AUTH', 'del:' + u.id);
  const b = await readJson(req);
  const row = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(u.id).first();
  if (!(await verifyPassword(env, String(b.password || '').slice(0, 128), row))) fail(401, 'bad_login', 'Password is wrong.');
  const { results } = await env.DB.prepare('SELECT key_o,key_d,key_t FROM photos WHERE user_id=?').bind(u.id).all();
  const keys = results.flatMap(r => [r.key_o, r.key_d, r.key_t]);
  for (let i = 0; i < keys.length; i += 1000) await env.BUCKET.delete(keys.slice(i, i + 1000));
  await env.DB.prepare('DELETE FROM users WHERE id=?').bind(u.id).run();
  return json({ ok: true }, 200, { 'set-cookie': clearCookie });
}
