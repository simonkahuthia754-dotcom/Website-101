import { json, fail, readJson, rateLimit, clientIp, secure } from '../lib/http.js';
import * as v from '../lib/validate.js';
import { requireUser, currentUser, verifyTurnstile } from '../lib/auth.js';
import { inspect, exifFields } from '../lib/images.js';

const PAGE = 24;
const COLS = `p.id,p.user_id,p.status,p.title,p.description,p.category,p.location,p.camera,p.lens,p.aperture,p.shutter,p.iso,p.focal,
  p.color,p.width,p.height,p.likes,p.downloads,p.created_at,u.username,u.display_name`;

export const photoJson = (p, { withStatus = false, liked } = {}) => ({
  id: p.id, title: p.title, description: p.description, category: p.category, location: p.location,
  camera: p.camera, lens: p.lens, aperture: p.aperture, shutter: p.shutter, iso: p.iso, focal: p.focal,
  color: p.color, width: p.width, height: p.height, likes: p.likes, downloads: p.downloads, createdAt: p.created_at,
  user: { username: p.username, displayName: p.display_name },
  thumb: `/media/t/${p.id}`, display: `/media/d/${p.id}`, original: `/media/o/${p.id}`,
  ...(withStatus ? { status: p.status } : {}), ...(liked !== undefined ? { liked } : {}),
});

export async function list(req, env) {
  await rateLimit(env, 'RL_READ', 'feed:' + clientIp(req));
  const s = new URL(req.url).searchParams;
  const page = v.int(s.get('page'), { min: 1, max: 100, def: 1 });
  const where = ["p.status='approved'", 'u.banned=0'], args = [];
  if (s.get('category')) { where.push('p.category=?'); args.push(v.category(s.get('category'))); }
  const q = v.text(s.get('q') || '', { max: 80, field: 'Search' }).toLowerCase();
  if (q) {
    const like = `%${v.likeEscape(q)}%`;
    where.push(`(lower(p.title) LIKE ? ESCAPE '\\' OR lower(p.location) LIKE ? ESCAPE '\\' OR lower(p.camera) LIKE ? ESCAPE '\\'
      OR lower(u.display_name) LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM photo_tags t WHERE t.photo_id=p.id AND t.tag=?))`);
    args.push(like, like, like, like, q);
  }
  const order = s.get('sort') === 'popular' ? 'p.likes DESC, p.created_at DESC' : 'p.created_at DESC';
  const { results } = await env.DB.prepare(`SELECT ${COLS} FROM photos p JOIN users u ON u.id=p.user_id WHERE ${where.join(' AND ')}
    ORDER BY ${order} LIMIT ? OFFSET ?`).bind(...args, PAGE + 1, (page - 1) * PAGE).all();
  return json({ items: results.slice(0, PAGE).map(p => photoJson(p)), next: results.length > PAGE ? page + 1 : null }, 200, { 'cache-control': 'public, max-age=30' });
}

async function load(env, id, viewer) {
  const p = await env.DB.prepare(`SELECT ${COLS} FROM photos p JOIN users u ON u.id=p.user_id WHERE p.id=?`).bind(v.id(id)).first();
  if (!p) fail(404, 'not_found', 'Photo not found.');
  const mine = viewer && (viewer.id === p.user_id || viewer.role === 'admin');
  if (p.status !== 'approved' && !mine) fail(404, 'not_found', 'Photo not found.');
  return { p, mine };
}

export async function get(req, env, { id }) {
  const viewer = await currentUser(env, req);
  const { p, mine } = await load(env, id, viewer);
  const liked = viewer ? !!(await env.DB.prepare('SELECT 1 FROM likes WHERE user_id=? AND photo_id=?').bind(viewer.id, p.id).first()) : false;
  const { results: tags } = await env.DB.prepare('SELECT tag FROM photo_tags WHERE photo_id=? ORDER BY tag').bind(p.id).all();
  const { results: more } = await env.DB.prepare(`SELECT ${COLS} FROM photos p JOIN users u ON u.id=p.user_id
    WHERE p.status='approved' AND p.user_id=? AND p.id<>? ORDER BY p.created_at DESC LIMIT 6`).bind(p.user_id, p.id).all();
  return json({ photo: { ...photoJson(p, { withStatus: mine, liked }), tags: tags.map(t => t.tag), canDelete: !!mine }, more: more.map(x => photoJson(x)) });
}

const MAX_ORIGINAL = 20 * 1024 * 1024, MAX_DISPLAY = 4 * 1024 * 1024, MAX_THUMB = 600 * 1024;
async function fileBytes(form, name, max, label) {
  const f = form.get(name);
  if (!f || typeof f === 'string') fail(400, 'invalid', `${label} is missing.`);
  if (f.size > max) fail(413, 'too_large', `${label} is too large.`);
  return new Uint8Array(await f.arrayBuffer());
}
function img(bytes, label, rule) {
  let r;
  try { r = inspect(bytes); } catch (e) { fail(400, 'bad_image', e.imageError ? `${label}: ${e.message}` : `${label} could not be read.`); }
  rule(r);
  return r;
}

export async function create(req, env) {
  const u = await requireUser(env, req);
  await rateLimit(env, 'RL_UPLOAD', 'up:' + u.id);
  const len = +req.headers.get('content-length') || 0;
  if (!len || len > MAX_ORIGINAL + MAX_DISPLAY + MAX_THUMB + 65536) fail(413, 'too_large', 'Upload is too large. Keep the original under 20 MB.');
  if (!(req.headers.get('content-type') || '').startsWith('multipart/form-data')) fail(415, 'bad_type', 'Send the photo as a form upload.');
  const daily = +env.MAX_UPLOADS_PER_DAY || 20;
  const { n } = await env.DB.prepare('SELECT COUNT(*) n FROM photos WHERE user_id=? AND created_at>?').bind(u.id, Date.now() - 864e5).first();
  if (n >= daily) fail(429, 'quota', `You can submit ${daily} photos a day. Try again tomorrow.`);

  let form; try { form = await req.formData(); } catch { fail(400, 'invalid', 'Upload could not be read.'); }
  await verifyTurnstile(env, req, form.get('turnstile'));
  const minEdge = +env.MIN_LONG_EDGE || 1200;
  const o = img(await fileBytes(form, 'original', MAX_ORIGINAL, 'Original'), 'Original', r => { if (Math.max(r.width, r.height) < minEdge) fail(400, 'bad_image', `Photos need at least ${minEdge}px on the long edge.`); });
  const d = img(await fileBytes(form, 'display', MAX_DISPLAY, 'Preview'), 'Preview', r => { if (r.mime === 'image/png' || Math.max(r.width, r.height) > 2400) fail(400, 'bad_image', 'Preview has the wrong size or format.'); });
  const t = img(await fileBytes(form, 'thumb', MAX_THUMB, 'Thumbnail'), 'Thumbnail', r => { if (r.mime === 'image/png' || Math.max(r.width, r.height) > 900) fail(400, 'bad_image', 'Thumbnail has the wrong size or format.'); });

  const f = k => form.get(k) ?? '';
  const ex = exifFields(o.exif);
  const row = {
    title: v.text(f('title'), { max: 80, min: 1, field: 'Title' }),
    description: v.text(f('description'), { max: 600, multiline: true, field: 'Description' }),
    category: v.category(f('category')),
    location: v.text(f('location'), { max: 60, field: 'Location' }),
    camera: v.text(f('camera') || ex.camera, { max: 40, field: 'Camera' }),
    lens: v.text(f('lens') || ex.lens, { max: 60, field: 'Lens' }),
    aperture: v.aperture(f('aperture') || ex.aperture), shutter: v.shutter(f('shutter') || ex.shutter),
    iso: v.iso(f('iso') || ex.iso), focal: v.focal(f('focal') || ex.focal),
    color: v.hexColor(f('color')),
  };
  const tags = v.tags(f('tags'));
  const id = v.newId(), status = env.AUTO_APPROVE === 'true' ? 'approved' : 'pending';
  const keys = { o: `o/${id}.${o.ext}`, d: `d/${id}.${d.ext}`, t: `t/${id}.${t.ext}` };
  await Promise.all([[keys.o, o], [keys.d, d], [keys.t, t]].map(([k, x]) => env.BUCKET.put(k, x.data, { httpMetadata: { contentType: x.mime }, customMetadata: { owner: u.id } })));
  try {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO photos (id,user_id,status,title,description,category,location,camera,lens,aperture,shutter,iso,focal,color,width,height,bytes,
        key_o,mime_o,key_d,mime_d,key_t,mime_t,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(id, u.id, status, row.title, row.description, row.category, row.location, row.camera, row.lens, row.aperture, row.shutter, row.iso, row.focal, row.color,
          o.width, o.height, o.data.length, keys.o, o.mime, keys.d, d.mime, keys.t, t.mime, Date.now()),
      ...tags.map(tag => env.DB.prepare('INSERT INTO photo_tags (photo_id,tag) VALUES (?,?)').bind(id, tag)),
    ]);
  } catch (e) { await env.BUCKET.delete(Object.values(keys)); throw e; }
  return json({ id, status }, 201);
}

export async function remove(req, env, { id }) {
  const u = await requireUser(env, req);
  await rateLimit(env, 'RL_WRITE', 'w:' + u.id);
  const p = await env.DB.prepare('SELECT id,user_id,key_o,key_d,key_t FROM photos WHERE id=?').bind(v.id(id)).first();
  if (!p || (p.user_id !== u.id && u.role !== 'admin')) fail(404, 'not_found', 'Photo not found.');
  await env.BUCKET.delete([p.key_o, p.key_d, p.key_t]);
  await env.DB.prepare('DELETE FROM photos WHERE id=?').bind(p.id).run();
  return json({ ok: true });
}

export async function like(req, env, { id }) {
  const u = await requireUser(env, req);
  await rateLimit(env, 'RL_WRITE', 'w:' + u.id);
  const { p } = await load(env, id, u);
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO likes (user_id,photo_id,created_at) VALUES (?,?,?)').bind(u.id, p.id, Date.now()).run();
  if (ins.meta.changes) await env.DB.prepare('UPDATE photos SET likes=likes+1 WHERE id=?').bind(p.id).run();
  else await env.DB.batch([
    env.DB.prepare('DELETE FROM likes WHERE user_id=? AND photo_id=?').bind(u.id, p.id),
    env.DB.prepare('UPDATE photos SET likes=MAX(0,likes-1) WHERE id=?').bind(p.id),
  ]);
  const { likes } = await env.DB.prepare('SELECT likes FROM photos WHERE id=?').bind(p.id).first();
  return json({ liked: !!ins.meta.changes, likes });
}

export async function report(req, env, { id }) {
  const u = await requireUser(env, req);
  await rateLimit(env, 'RL_WRITE', 'w:' + u.id);
  const { p } = await load(env, id, u);
  const b = await readJson(req);
  const reason = v.text(b.reason, { max: 300, min: 3, multiline: true, field: 'Reason' });
  await env.DB.prepare('INSERT OR IGNORE INTO reports (id,photo_id,user_id,reason,created_at) VALUES (?,?,?,?,?)').bind(v.newId(), p.id, u.id, reason, Date.now()).run();
  const { n } = await env.DB.prepare('SELECT COUNT(*) n FROM reports WHERE photo_id=?').bind(p.id).first();
  if (n >= (+env.REPORT_THRESHOLD || 3)) await env.DB.prepare("UPDATE photos SET status='pending' WHERE id=? AND status='approved'").bind(p.id).run(); // auto-hide for review
  return json({ ok: true });
}

export async function profile(req, env, { username }) {
  await rateLimit(env, 'RL_READ', 'feed:' + clientIp(req));
  const name = String(username).toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(name)) fail(404, 'not_found', 'Photographer not found.');
  const u = await env.DB.prepare('SELECT id,username,display_name,bio,created_at FROM users WHERE username=? AND banned=0').bind(name).first();
  if (!u) fail(404, 'not_found', 'Photographer not found.');
  const viewer = await currentUser(env, req), mine = viewer?.id === u.id;
  const { results } = await env.DB.prepare(`SELECT ${COLS} FROM photos p JOIN users u ON u.id=p.user_id WHERE p.user_id=? ${mine ? '' : "AND p.status='approved'"}
    ORDER BY p.created_at DESC LIMIT 200`).bind(u.id).all();
  const stats = await env.DB.prepare("SELECT COALESCE(SUM(likes),0) likes, COALESCE(SUM(downloads),0) downloads FROM photos WHERE user_id=? AND status='approved'").bind(u.id).first();
  return json({ user: { username: u.username, displayName: u.display_name, bio: u.bio, joined: u.created_at, ...stats }, mine, items: results.map(p => photoJson(p, { withStatus: mine })) });
}

const SIZES = { o: 'key_o', d: 'key_d', t: 'key_t' };
export async function media(req, env, { size, id }, ctx) {
  const col = SIZES[size];
  if (!col) fail(404, 'not_found', 'Not found.');
  const p = await env.DB.prepare(`SELECT p.id,p.user_id,p.status,p.title,p.${col} k,p.mime_${size} mime FROM photos p WHERE p.id=?`).bind(v.id(id)).first();
  if (!p) fail(404, 'not_found', 'Not found.');
  let viewer = null;
  if (p.status !== 'approved') { viewer = await currentUser(env, req); if (!viewer || (viewer.id !== p.user_id && viewer.role !== 'admin')) fail(404, 'not_found', 'Not found.'); }
  const obj = await env.BUCKET.get(p.k);
  if (!obj) fail(404, 'not_found', 'Not found.');
  const dl = new URL(req.url).searchParams.get('dl') === '1';
  const mime = ['image/jpeg', 'image/png', 'image/webp'].includes(p.mime) ? p.mime : 'application/octet-stream';
  const name = (p.title.normalize('NFKD').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'photo') + `-darkroom-${p.id}.${p.k.split('.').pop()}`;
  if (dl && size === 'o') { await rateLimit(env, 'RL_READ', 'dl:' + clientIp(req)); ctx.waitUntil(env.DB.prepare('UPDATE photos SET downloads=downloads+1 WHERE id=?').bind(p.id).run()); }
  return secure(new Response(obj.body, { headers: {
    'content-type': mime, 'content-length': String(obj.size), etag: obj.httpEtag,
    'content-disposition': `${dl ? 'attachment' : 'inline'}; filename="${name}"`,
    'cache-control': p.status === 'approved' && !dl ? 'public, max-age=86400' : 'private, no-store',
  } }), 'media');
}
