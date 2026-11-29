// Passwords (PBKDF2-SHA256 + optional pepper), sessions (hashed tokens, __Host- cookie), Turnstile.
import { fail, clientIp } from './http.js';

const enc = new TextEncoder();
const ITER = 100000; // Workers' PBKDF2 ceiling
const SESSION_DAYS = 30;
export const COOKIE = '__Host-lemi_session';

export const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const b64url = buf => b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hex = buf => [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, '0')).join('');
export const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

async function pepper(env, pw) {
  if (!env.PASSWORD_PEPPER) return enc.encode(pw);
  const k = await crypto.subtle.importKey('raw', enc.encode(env.PASSWORD_PEPPER), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(pw)));
}

export async function hashPassword(env, pw, salt = crypto.getRandomValues(new Uint8Array(16)), iter = ITER) {
  const key = await crypto.subtle.importKey('raw', await pepper(env, pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256);
  return { hash: b64(bits), salt: b64(salt), iter };
}

export function safeEqual(a, b) {
  const x = enc.encode(a), y = enc.encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

export async function verifyPassword(env, pw, user) {
  const { hash } = await hashPassword(env, pw, unb64(user.pw_salt), user.pw_iter);
  return safeEqual(hash, user.pw_hash);
}
// Spend the same time on unknown usernames so response timing can't enumerate accounts.
let dummy;
export async function burnTime(env, pw) {
  dummy ??= await hashPassword(env, 'dummy-password-for-timing');
  await verifyPassword(env, pw, { pw_salt: dummy.salt, pw_iter: dummy.iter, pw_hash: dummy.hash });
}

export async function createSession(env, req, userId) {
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now(), exp = now + SESSION_DAYS * 864e5;
  await env.DB.prepare('INSERT INTO sessions (id,user_id,created_at,expires_at,ua) VALUES (?,?,?,?,?)')
    .bind(await sha256(token), userId, now, exp, (req.headers.get('user-agent') || '').slice(0, 200)).run();
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}`;
}
export const clearCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

export function readToken(req) {
  const m = (req.headers.get('cookie') || '').match(/(?:^|;\s*)__Host-lemi_session=([A-Za-z0-9_-]{43})(?:;|$)/);
  return m ? m[1] : null;
}

export async function currentUser(env, req) {
  const t = readToken(req);
  if (!t) return null;
  return env.DB.prepare(`SELECT u.id,u.username,u.display_name,u.bio,u.role FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.id=? AND s.expires_at>? AND u.banned=0`).bind(await sha256(t), Date.now()).first();
}
export async function requireUser(env, req) {
  const u = await currentUser(env, req);
  if (!u) fail(401, 'auth', 'Sign in to do that.');
  return u;
}
export async function requireAdmin(env, req) {
  const u = await requireUser(env, req);
  if (u.role !== 'admin') fail(403, 'forbidden', 'Admins only.');
  return u;
}

export async function verifyTurnstile(env, req, token) {
  if (!env.TURNSTILE_SECRET) return;
  if (typeof token !== 'string' || !token || token.length > 2048) fail(400, 'captcha', 'Complete the human check and try again.');
  const body = new FormData();
  body.append('secret', env.TURNSTILE_SECRET); body.append('response', token); body.append('remoteip', clientIp(req));
  const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body }).then(r => r.json()).catch(() => ({}));
  if (!r.success) fail(400, 'captcha', 'Human check failed. Try again.');
}
