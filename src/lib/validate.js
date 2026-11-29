// Input sanitizers. Everything from a client or a third-party API passes through here.
import { fail } from './http.js';

export const CATEGORIES = ['nature', 'landscapes', 'mountains', 'ocean', 'sky', 'flowers', 'plants', 'animals', 'wildlife', 'pets', 'street', 'city', 'architecture', 'interiors', 'travel', 'africa', 'culture', 'people', 'portraits', 'fashion', 'beauty', 'wedding', 'events', 'food', 'drinks', 'night', 'minimal', 'abstract', 'textures', 'black-and-white', 'film', 'aerial', 'macro', 'space', 'sports', 'fitness', 'cars', 'technology', 'business', 'art', 'music', 'health'];
// Controls (keep \n optionally), bidi overrides, zero-width & BOM chars: used for spoofing and log/UI tricks.
const CTRL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
const INVIS = /[​-‏‪-‮⁠-⁩﻿­]/g;

export function text(v, { max = 120, min = 0, multiline = false, field = 'Field' } = {}) {
  if (v == null) v = '';
  if (typeof v !== 'string') fail(400, 'invalid', `${field} must be text.`);
  let s = v.normalize('NFC').replace(CTRL, '').replace(INVIS, '').replace(/\r\n?/g, '\n');
  s = multiline ? s.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim() : s.replace(/\s+/g, ' ').trim();
  if ([...s].length > max) fail(400, 'invalid', `${field} must be ${max} characters or fewer.`);
  if ([...s].length < min) fail(400, 'invalid', min === 1 ? `${field} is required.` : `${field} must be at least ${min} characters.`);
  return s;
}

export function username(v) {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (!/^[a-z0-9](?:[a-z0-9_]{1,22})[a-z0-9]$/.test(s)) fail(400, 'invalid', 'Username must be 3–24 characters: letters, numbers and underscores.');
  if (RESERVED.has(s)) fail(400, 'invalid', 'That username is reserved.');
  return s;
}
const RESERVED = new Set(['admin', 'administrator', 'root', 'api', 'media', 'lemi', 'support', 'help', 'login', 'join', 'upload', 'settings', 'search', 'explore', 'system', 'moderator', 'null', 'undefined']);

const WEAK = new Set(['password', 'password1', 'password123', '12345678', '123456789', '1234567890', 'qwertyuiop', 'iloveyou', 'letmein123', 'admin12345', 'photography', 'lemi123']);
export function password(v, uname = '') {
  if (typeof v !== 'string' || v.length < 10 || v.length > 128) fail(400, 'invalid', 'Password must be 10–128 characters.');
  const low = v.toLowerCase();
  if (WEAK.has(low) || (uname && low.includes(uname)) || /^(.)\1+$/.test(v)) fail(400, 'invalid', 'Choose a less guessable password.');
  return v;
}

export const category = v => {
  const s = typeof v === 'string' ? v.toLowerCase() : '';
  if (!CATEGORIES.includes(s)) fail(400, 'invalid', 'Pick a category from the list.');
  return s;
};

export function tags(v) {
  const raw = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [];
  const out = new Set();
  for (const t of raw.slice(0, 30)) {
    if (typeof t !== 'string') continue;
    const s = t.normalize('NFC').toLowerCase().replace(INVIS, '').replace(/[^\p{L}\p{N} \-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 24);
    if (s.length >= 2) out.add(s);
    if (out.size >= 10) break;
  }
  return [...out];
}

// Camera settings: short, tightly-shaped strings.
export const aperture = v => { const s = text(v, { max: 8, field: 'Aperture' }); if (s && !/^f\/\d{1,2}(\.\d)?$/i.test(s)) fail(400, 'invalid', 'Aperture looks like f/2.8.'); return s.toLowerCase(); };
export const shutter = v => { const s = text(v, { max: 10, field: 'Shutter' }); if (s && !/^(1\/\d{1,5}|\d{1,3}(\.\d)?s?)$/.test(s)) fail(400, 'invalid', 'Shutter looks like 1/250 or 2s.'); return s; };
export const iso = v => { const s = text(String(v ?? ''), { max: 6, field: 'ISO' }); if (s && !/^\d{2,6}$/.test(s)) fail(400, 'invalid', 'ISO is a number like 400.'); return s; };
export const focal = v => { const s = text(String(v ?? ''), { max: 8, field: 'Focal length' }); if (s && !/^\d{1,4}(\.\d)?\s?mm$/i.test(s)) fail(400, 'invalid', 'Focal length looks like 35mm.'); return s.replace(/\s/g, '').toLowerCase(); };

export const id = (v, field = 'id') => { if (typeof v !== 'string' || !/^[A-Za-z0-9]{12}$/.test(v)) fail(404, 'not_found', 'Not found.'); return v; };
export const int = (v, { min = 0, max = 1e9, def = 0 } = {}) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
export const likeEscape = s => s.replace(/[\\%_]/g, c => '\\' + c);

// Third-party URLs: https only, and only from hosts we expect for that provider.
export function safeUrl(v, hosts) {
  try { const u = new URL(v); return u.protocol === 'https:' && hosts.some(h => u.hostname === h || u.hostname.endsWith('.' + h)) && !u.username && !u.password ? u.href : null; }
  catch { return null; }
}
export const hexColor = v => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : '');

const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
export function newId(n = 12) {
  const b = crypto.getRandomValues(new Uint8Array(n)); let s = '';
  for (const x of b) s += ALPH[x % ALPH.length]; // 56 chars; slight bias irrelevant for non-secret ids
  return s.padEnd(12, 'x').slice(0, 12).replace(/[^A-Za-z0-9]/g, 'x');
}
