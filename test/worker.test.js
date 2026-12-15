import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/index.js';
import { inspect } from '../src/lib/images.js';
import { makeEnv, client, makeLimiter } from './harness.js';

const fx = n => readFileSync(new URL('./fixtures/' + n, import.meta.url));
const has = (buf, s) => Buffer.from(buf).includes(Buffer.from(s));
function photoForm(o = {}) {
  const f = new FormData();
  f.append('original', new Blob([o.original ?? fx('original.jpg')]), 'a.jpg');
  f.append('display', new Blob([o.display ?? fx('display.jpg')]), 'd.jpg');
  f.append('thumb', new Blob([o.thumb ?? fx('thumb.webp')]), 't.webp');
  for (const [k, v] of Object.entries({ title: 'Fog over the hills', category: 'nature', tags: 'fog, Hills, sunrise', color: '#336699', ...o.fields })) f.append(k, v);
  return f;
}
async function signup(env, name = 'zphoto') {
  const c = client(worker, env);
  const r = await c.call('POST', '/api/auth/register', { body: { username: name, displayName: 'Z Photo', password: 'a long safe passphrase' } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return c;
}

test('images: JPEG metadata is stripped, settings extracted, GPS/serial/artist gone', () => {
  const src = fx('original.jpg');
  assert.ok(has(src, 'Secret Name') && has(src, 'SN123456'));
  const r = inspect(src);
  assert.equal(r.mime, 'image/jpeg'); assert.equal(r.width, 1600); assert.equal(r.height, 1067);
  assert.equal(r.exif.model, 'X-T5'); assert.equal(r.exif.fnumber, 2.8); assert.equal(r.exif.exposure, '1/250'); assert.equal(r.exif.iso, 400);
  assert.ok(!has(r.data, 'Secret Name') && !has(r.data, 'SN123456') && !has(r.data, 'FUJIFILM') && !has(r.data, 'Exif'));
  assert.ok(inspect(r.data).width === 1600, 'stripped file still parses');
});
test('images: PNG and WebP text/EXIF chunks are stripped', () => {
  for (const n of ['original.png', 'original.webp']) {
    const r = inspect(fx(n));
    assert.ok(has(fx(n), 'Secret Name'));
    assert.ok(!has(r.data, 'Secret Name'), n);
    assert.equal(inspect(r.data).width, r.width);
  }
});
test('images: disguised and unsupported files are rejected', () => {
  for (const n of ['evil.jpg', 'evil.svg']) assert.throws(() => inspect(fx(n)), /accepted|small/);
  const trunc = fx('original.jpg').subarray(0, 400);
  assert.throws(() => inspect(trunc), /Corrupt/);
});

test('security headers on pages, API and media', async () => {
  const env = makeEnv(); const c = client(worker, env);
  const page = await c.call('GET', '/');
  for (const h of ['content-security-policy', 'strict-transport-security', 'x-content-type-options', 'x-frame-options', 'referrer-policy', 'permissions-policy', 'cross-origin-opener-policy'])
    assert.ok(page.headers.get(h), h);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
  assert.doesNotMatch(page.headers.get('content-security-policy'), /unsafe-inline.*script|unsafe-eval/);
  const api = await c.call('GET', '/api/me');
  assert.equal(api.headers.get('cache-control'), 'no-store');
  assert.ok(api.headers.get('content-security-policy'));
});

test('CSRF: writes without our header or from another origin are blocked', async () => {
  const env = makeEnv(); const c = client(worker, env);
  const body = { username: 'evil', password: 'a long safe passphrase' };
  assert.equal((await c.call('POST', '/api/auth/register', { body, headers: { 'x-lemi': '' } })).status, 403);
  assert.equal((await c.call('POST', '/api/auth/register', { body, headers: { origin: 'https://evil.example' } })).status, 403);
  assert.equal((await c.call('POST', '/api/auth/register', { body, headers: { origin: '', 'sec-fetch-site': 'cross-site' } })).status, 403);
});

test('auth: register, cookie flags, login, lockout, logout', async () => {
  const env = makeEnv(); const c = client(worker, env);
  const r = await c.call('POST', '/api/auth/register', { body: { username: 'Kamau_Shoots', password: 'a long safe passphrase', displayName: '  Kamau‮  ' } });
  assert.equal(r.status, 201);
  assert.equal(r.data.user.username, 'kamau_shoots');
  assert.equal(r.data.user.displayName, 'Kamau', 'bidi override stripped, trimmed');
  const sc = r.headers.get('set-cookie');
  assert.match(sc, /^__Host-lemi_session=/); for (const f of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) assert.ok(sc.includes(f), f);
  const row = env.DB.raw.prepare('SELECT pw_hash, pw_iter FROM users').get();
  assert.equal(row.pw_iter, 100000); assert.ok(!row.pw_hash.includes('passphrase'));
  const tok = sc.split(';')[0].split('=')[1];
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) n FROM sessions WHERE id=?').get(tok).n, 0, 'raw token never stored');
  assert.equal((await c.call('GET', '/api/me')).data.user.username, 'kamau_shoots');

  // duplicates, weak passwords, bad usernames
  assert.equal((await client(worker, env).call('POST', '/api/auth/register', { body: { username: 'KAMAU_SHOOTS', password: 'a long safe passphrase' } })).status, 409);
  assert.equal((await client(worker, env).call('POST', '/api/auth/register', { body: { username: 'newbie', password: 'password123' } })).status, 400);
  assert.equal((await client(worker, env).call('POST', '/api/auth/register', { body: { username: 'admin', password: 'a long safe passphrase' } })).status, 400);
  assert.equal((await client(worker, env).call('POST', '/api/auth/register', { body: { username: "x'; DROP TABLE users;--", password: 'a long safe passphrase' } })).status, 400);

  // same error for unknown user and wrong password
  const a = await client(worker, env).call('POST', '/api/auth/login', { body: { username: 'nobody', password: 'whatever12345' } });
  const b = await client(worker, env).call('POST', '/api/auth/login', { body: { username: 'kamau_shoots', password: 'wrong password!!' } });
  assert.equal(a.status, 401); assert.deepEqual(a.data, b.data);
  for (let i = 0; i < 7; i++) await client(worker, env).call('POST', '/api/auth/login', { body: { username: 'kamau_shoots', password: 'wrong password!!' } });
  const locked = await client(worker, env).call('POST', '/api/auth/login', { body: { username: 'kamau_shoots', password: 'a long safe passphrase' } });
  assert.equal(locked.status, 429, 'locked after 8 failures even with right password');

  assert.equal((await c.call('POST', '/api/auth/logout')).status, 200);
  assert.equal((await c.call('GET', '/api/me')).data.user, null);
});

test('rate limiting returns 429', async () => {
  const env = makeEnv({ RL_AUTH: makeLimiter(2) }); const c = client(worker, env);
  const body = { username: 'nobody', password: 'whatever12345' };
  await c.call('POST', '/api/auth/login', { body }); await c.call('POST', '/api/auth/login', { body });
  assert.equal((await c.call('POST', '/api/auth/login', { body })).status, 429);
});

test('upload: valid photo is scrubbed, EXIF fills blanks, tags sanitised, served with locked headers', async () => {
  const env = makeEnv(); const c = await signup(env);
  const r = await c.call('POST', '/api/photos', { form: photoForm({ fields: { title: '<img src=x onerror=alert(1)>', tags: 'fog, <script>, Hills,, sunrise, fog' } }) });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const { photo } = (await c.call('GET', '/api/photos/' + r.data.id)).data;
  assert.equal(photo.title, '<img src=x onerror=alert(1)>', 'stored as plain text; the UI renders with textContent');
  assert.deepEqual(photo.tags, ['fog', 'hills', 'script', 'sunrise']);
  assert.equal(photo.camera, 'FUJIFILM X-T5'); assert.equal(photo.aperture, 'f/2.8'); assert.equal(photo.shutter, '1/250'); assert.equal(photo.iso, '400'); assert.equal(photo.focal, '35mm');
  const stored = env.BUCKET.m.get(`o/${r.data.id}.jpg`).data;
  assert.ok(!has(stored, 'Secret Name') && !has(stored, 'SN123456'), 'metadata stripped before storage');
  const m = await c.call('GET', `/media/o/${r.data.id}?dl=1`, { raw: true });
  assert.equal(m.status, 200);
  assert.equal(m.headers.get('content-type'), 'image/jpeg');
  assert.match(m.headers.get('content-security-policy'), /sandbox/);
  assert.equal(m.headers.get('x-content-type-options'), 'nosniff');
  assert.match(m.headers.get('content-disposition'), /^attachment; filename="[A-Za-z0-9_-]+\.jpg"$/);
});

test('upload: rejects fakes, tiny photos, oversize previews, bad fields, anonymous users', async () => {
  const env = makeEnv(); const c = await signup(env);
  const cases = [
    [{ original: fx('evil.jpg') }, 400, /JPEG, PNG and WebP/],
    [{ original: fx('evil.svg') }, 400, /JPEG, PNG and WebP/],
    [{ original: fx('small.jpg') }, 400, /1200px/],
    [{ display: fx('original.png') }, 400, /Preview/],
    [{ thumb: fx('original.jpg') }, 400, /Thumbnail/],
    [{ fields: { category: 'weapons' } }, 400, /category/],
    [{ fields: { title: '' } }, 400, /Title is required/],
    [{ fields: { aperture: '<b>2.8' } }, 400, /Aperture/],
  ];
  for (const [o, status, re] of cases) { const r = await c.call('POST', '/api/photos', { form: photoForm(o) }); assert.equal(r.status, status, JSON.stringify(o.fields || Object.keys(o))); assert.match(r.data.error.message, re); }
  assert.equal(env.BUCKET.m.size, 0, 'nothing stored for rejected uploads');
  const anon = client(worker, env);
  assert.equal((await anon.call('POST', '/api/photos', { form: photoForm() })).status, 401);
});

test('moderation: pending photos are invisible to others; admin approves; reports auto-hide', async () => {
  const env = makeEnv({ AUTO_APPROVE: 'false' });
  const owner = await signup(env, 'owner1'), other = await signup(env, 'other1');
  const { id } = (await owner.call('POST', '/api/photos', { form: photoForm() })).data;
  assert.equal((await other.call('GET', '/api/photos/' + id)).status, 404);
  assert.equal((await other.call('GET', `/media/d/${id}`, { raw: true })).status, 404);
  assert.equal((await owner.call('GET', `/media/d/${id}`, { raw: true })).status, 200);
  assert.equal((await other.call('GET', '/api/photos')).data.items.length, 0);
  assert.equal((await other.call('GET', '/api/admin/queue')).status, 403);
  env.DB.raw.prepare("UPDATE users SET role='admin' WHERE username='owner1'").run();
  assert.equal((await owner.call('GET', '/api/admin/queue')).data.items.length, 1);
  assert.equal((await owner.call('POST', '/api/admin/photos/' + id, { body: { status: 'approved' } })).status, 200);
  assert.equal((await other.call('GET', '/api/photos')).data.items.length, 1);
  // three distinct reports pull it back for review
  for (const n of ['rep1', 'rep2', 'rep3']) { const u = await signup(env, n); assert.equal((await u.call('POST', `/api/photos/${id}/report`, { body: { reason: 'Not their photo' } })).status, 200); }
  assert.equal((await other.call('GET', '/api/photos')).data.items.length, 0);
});

test('likes toggle, delete permissions, search is injection-safe', async () => {
  const env = makeEnv(); const a = await signup(env, 'alpha'), b = await signup(env, 'bravo');
  const { id } = (await a.call('POST', '/api/photos', { form: photoForm({ fields: { title: '100% pure fog_light' } }) })).data;
  assert.deepEqual((await b.call('POST', `/api/photos/${id}/like`)).data, { liked: true, likes: 1 });
  assert.deepEqual((await b.call('POST', `/api/photos/${id}/like`)).data, { liked: false, likes: 0 });
  assert.equal((await b.call('DELETE', '/api/photos/' + id)).status, 404, 'cannot delete others');
  for (const q of ["' OR 1=1 --", '%', '_', 'fog\\']) assert.equal((await b.call('GET', '/api/photos?q=' + encodeURIComponent(q))).status, 200);
  assert.equal((await b.call('GET', '/api/photos?q=' + encodeURIComponent('%'))).data.items.length, 1, '% is literal and matches "100%"');
  assert.equal((await b.call('GET', '/api/photos?q=' + encodeURIComponent('zz%zz'))).data.items.length, 0);
  assert.equal((await b.call('GET', '/api/photos?q=hills')).data.items.length, 1, 'tag match');
  assert.equal((await b.call('GET', '/api/photos/%2e%2e%2f%2e%2e%2fetc%2fpasswd')).status, 404);
  assert.equal((await b.call('GET', '/api/photos/' + "abc'--")).status, 404);
  assert.equal((await a.call('DELETE', '/api/photos/' + id)).status, 200);
  assert.equal(env.BUCKET.m.size, 0, 'files removed with the photo');
});

test('account: change password signs out other sessions; delete removes everything', async () => {
  const env = makeEnv(); const c = await signup(env, 'mover');
  await c.call('POST', '/api/photos', { form: photoForm() });
  const second = client(worker, env);
  await second.call('POST', '/api/auth/login', { body: { username: 'mover', password: 'a long safe passphrase' } });
  assert.equal((await c.call('POST', '/api/me/password', { body: { current: 'a long safe passphrase', next: 'another long passphrase' } })).status, 200);
  assert.equal((await second.call('GET', '/api/me')).data.user, null);
  assert.equal((await c.call('GET', '/api/me')).data.user.username, 'mover');
  assert.equal((await c.call('DELETE', '/api/me', { body: { password: 'another long passphrase' } })).status, 200);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) n FROM photos').get().n, 0);
  assert.equal(env.BUCKET.m.size, 0);
});

test('discover: provider data is normalised and unsafe URLs are dropped; keys never leak', async () => {
  const env = makeEnv({ UNSPLASH_ACCESS_KEY: 'uk-secret', PEXELS_API_KEY: 'pk-secret' });
  const real = globalThis.fetch;
  globalThis.fetch = async (url, opt) => {
    url = String(url);
    if (url.startsWith('https://api.unsplash.com/')) {
      assert.equal(opt.headers.authorization, 'Client-ID uk-secret');
      return Response.json({ results: [
        { id: 'abc', width: 4000, height: 3000, color: '#112233', alt_description: 'A <b>lake</b>', urls: { small: 'https://images.unsplash.com/s', regular: 'https://images.unsplash.com/r' }, user: { name: 'Ana', links: { html: 'https://unsplash.com/@ana' } }, links: { html: 'https://unsplash.com/photos/abc' } },
        { id: 'bad', width: 1, height: 1, urls: { small: 'javascript:alert(1)', regular: 'https://evil.example/x.jpg' }, user: { name: 'X' }, links: { html: 'https://evil.example' } },
      ] });
    }
    if (url.startsWith('https://api.pexels.com/')) return Response.json({ photos: [{ id: 9, width: 10, height: 10, avg_color: 'red;}', alt: 'Dog', photographer: 'Kofi', photographer_url: 'https://www.pexels.com/@kofi', url: 'https://www.pexels.com/photo/9', src: { medium: 'https://images.pexels.com/m', large2x: 'https://images.pexels.com/l' } }] });
    throw new Error('unexpected ' + url);
  };
  try {
    const c = client(worker, env);
    const r = await c.call('GET', '/api/discover?q=lake');
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.items.map(i => i.id), ['unsplash:abc', 'pexels:9']);
    assert.equal(r.data.items[0].sourceUrl, 'https://unsplash.com/photos/abc?utm_source=lemi&utm_medium=referral');
    assert.equal(r.data.items[1].color, '', 'invalid colour dropped');
    assert.ok(!JSON.stringify(r.data).includes('secret'));
    const cfg = await c.call('GET', '/api/config');
    assert.deepEqual(cfg.data.providers, ['unsplash', 'pexels']);
    assert.ok(!JSON.stringify(cfg.data).includes('secret'));
  } finally { globalThis.fetch = real; }
});

test('oversized JSON and wrong content types are refused', async () => {
  const env = makeEnv(); const c = client(worker, env);
  const big = await c.call('POST', '/api/auth/login', { body: { username: 'x', password: 'y'.repeat(20000) } });
  assert.equal(big.status, 413);
  const r = await c.call('POST', '/api/auth/login', { headers: { 'content-type': 'text/plain' } });
  assert.equal(r.status, 415);
  assert.equal((await c.call('PUT', '/api/photos')).status, 405);
  assert.equal((await c.call('GET', '/api/nope')).status, 404);
});

test('download proxy: only allow-listed photo CDNs, images only, no redirects, safe filename', async () => {
  const env = makeEnv(); const c = client(worker, env);
  const real = globalThis.fetch; const seen = [];
  globalThis.fetch = async (url, opt) => {
    seen.push(String(url)); assert.equal(opt.redirect, 'manual');
    if (String(url).includes('html')) return new Response('<script>alert(1)</script>', { headers: { 'content-type': 'text/html' } });
    if (String(url).includes('moved')) return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } });
    return new Response(fx('display.jpg'), { headers: { 'content-type': 'image/jpeg', 'content-length': String(fx('display.jpg').length) } });
  };
  try {
    for (const u of ['https://evil.example/x.jpg', 'http://images.unsplash.com/x', 'javascript:alert(1)', 'https://images.unsplash.com.evil.example/x', 'https://user:pw@images.pexels.com/x', 'https://169.254.169.254/latest'])
      assert.equal((await c.call('GET', '/api/dl?u=' + encodeURIComponent(u))).status, 400, u);
    assert.equal(seen.length, 0, 'never fetched a disallowed host');
    assert.equal((await c.call('GET', '/api/dl?u=' + encodeURIComponent('https://images.pexels.com/html'))).status, 502);
    assert.equal((await c.call('GET', '/api/dl?u=' + encodeURIComponent('https://images.pexels.com/moved'))).status, 502);
    const ok = await c.call('GET', '/api/dl?u=' + encodeURIComponent('https://images.unsplash.com/photo-1?w=640') + '&n=' + encodeURIComponent('My "lake"/../x<script>'), { raw: true });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('content-type'), 'image/jpeg');
    assert.equal(ok.headers.get('content-disposition'), 'attachment; filename="Mylakexscript.jpg"');
    assert.match(ok.headers.get('content-security-policy'), /sandbox/);
  } finally { globalThis.fetch = real; }
});

test('B2 client: AWS SigV4 test vector and put/get/delete round trip', async () => {
  const { sign, b2 } = await import('../src/lib/s3.js');
  const h = await sign({ method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/test.txt', headers: { Range: 'bytes=0-9' }, payloadHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', region: 'us-east-1', keyId: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', date: new Date('2013-05-24T00:00:00Z') });
  assert.match(h.authorization, /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
  const store = new Map();
  const f = async (url, o) => { const k = new URL(url).pathname;
    assert.match(o.headers.authorization, /^AWS4-HMAC-SHA256 Credential=kid\//);
    if (o.method === 'PUT') { store.set(k, o.body); return new Response(null, { status: 200 }); }
    if (o.method === 'DELETE') { store.delete(k); return new Response(null, { status: 204 }); }
    return store.has(k) ? new Response(store.get(k), { headers: { etag: '"x"', 'content-length': String(store.get(k).length) } }) : new Response('', { status: 404 }); };
  const bk = b2({ B2_ENDPOINT: 's3.us-west-004.backblazeb2.com', B2_BUCKET: 'lemi', B2_KEY_ID: 'kid', B2_APP_KEY: 'sec' }, f);
  await bk.put('o/a b.jpg', new Uint8Array([1, 2, 3]), { httpMetadata: { contentType: 'image/jpeg' } });
  assert.deepEqual(store.has('/lemi/o/a%20b.jpg'), true);
  const g = await bk.get('o/a b.jpg'); assert.equal(g.size, 3);
  await bk.delete(['o/a b.jpg']); assert.equal(await bk.get('o/a b.jpg'), null);
  assert.throws(() => b2({ B2_ENDPOINT: 'evil.com', B2_BUCKET: 'x', B2_KEY_ID: 'k', B2_APP_KEY: 's' }));
});
