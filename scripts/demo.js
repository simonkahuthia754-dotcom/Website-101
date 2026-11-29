// Preview-only: simulates the Lemi API in the browser with painted sample frames.
// Loaded ONLY by the standalone preview build (scripts/build-preview.js), never by the deployed site.
(() => {
const rng = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
function paint(kind, w, h, seed) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'), r = rng(seed);
  const g = (a, b, st) => { const l = x.createLinearGradient(0, a, 0, b); st.forEach((s, i) => l.addColorStop(i / (st.length - 1), s)); return l; };
  const ridge = (base, amp, col, k = .6) => { x.fillStyle = col; x.beginPath(); x.moveTo(0, h); let y = base; for (let i = 0; i <= w; i += w / 70) { y += (r() - .5) * amp * k; y = Math.max(base - amp, Math.min(base + amp, y)); x.lineTo(i, y); } x.lineTo(w, h); x.fill(); };
  const K = {
    peaks() { x.fillStyle = g(0, h, ['#f6c59a', '#e98f75', '#7a5c8e']); x.fillRect(0, 0, w, h); x.fillStyle = '#fff3d6'; x.beginPath(); x.arc(w * .68, h * .36, w * .07, 0, 7); x.fill(); ['#8d6a8f', '#5f4a74', '#3d3355', '#211d33'].forEach((c, i) => ridge(h * (.45 + i * .13), h * .12, c, .9)); },
    fog() { x.fillStyle = g(0, h, ['#cfd8d6', '#eef0ee']); x.fillRect(0, 0, w, h); ['#aebbb7', '#8a9b96', '#62756f', '#3b4d48'].forEach((c, i) => { ridge(h * (.35 + i * .17), h * .06, c); x.fillStyle = 'rgba(238,240,238,.35)'; x.fillRect(0, h * (.3 + i * .17), w, h * .1); }); for (let i = 0; i < 50; i++) { const tx = r() * w, ty = h * .78 + r() * h * .22, th = h * (.07 + r() * .12); x.fillStyle = '#1f2d29'; x.beginPath(); x.moveTo(tx, ty - th); x.lineTo(tx - th * .25, ty); x.lineTo(tx + th * .25, ty); x.fill(); } },
    sea() { x.fillStyle = g(0, h * .55, ['#1d3557', '#e76f51', '#f4a261']); x.fillRect(0, 0, w, h * .55); x.fillStyle = g(h * .55, h, ['#c96a4f', '#2a3d5c', '#0e1a2b']); x.fillRect(0, h * .55, w, h * .45); x.fillStyle = '#ffe1b0'; x.beginPath(); x.arc(w * .5, h * .55, w * .09, Math.PI, 0); x.fill(); for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(255,214,160,${.5 * r()})`; x.fillRect(w * .5 - r() * w * .2, h * (.56 + r() * .4), r() * w * .22, 2); } },
    dunes() { x.fillStyle = g(0, h, ['#7fb3d5', '#f0d9b5']); x.fillRect(0, 0, w, h); ['#e0a96d', '#c98447', '#a8642f', '#7c4520'].forEach((c, i) => { x.fillStyle = c; x.beginPath(); x.moveTo(0, h); const b = h * (.5 + i * .12); for (let t = 0; t <= w; t += 4) x.lineTo(t, b + Math.sin(t / w * Math.PI * (1.2 + i * .4) + i) * h * .06); x.lineTo(w, h); x.fill(); }); },
    city() { x.fillStyle = g(0, h, ['#0b1026', '#2b2d5c', '#6a3d6d']); x.fillRect(0, 0, w, h); for (let i = 0; i < 160; i++) { x.fillStyle = `rgba(255,255,255,${r() * .8})`; x.fillRect(r() * w, r() * h * .4, 1.5, 1.5); } let bx = 0; while (bx < w) { const bw = w * (.05 + r() * .08), bh = h * (.25 + r() * .5); x.fillStyle = `hsl(240,25%,${8 + r() * 8}%)`; x.fillRect(bx, h - bh, bw, bh); for (let wy = h - bh + 8; wy < h - 6; wy += 10) for (let wx = bx + 5; wx < bx + bw - 6; wx += 8) if (r() > .55) { x.fillStyle = r() > .3 ? '#ffcf70' : '#8fd3ff'; x.fillRect(wx, wy, 4, 5); } bx += bw + 2; } },
    street() { x.fillStyle = g(0, h, ['#2a2622', '#5a4a3a']); x.fillRect(0, 0, w, h); x.fillStyle = '#d8c3a5'; x.beginPath(); x.moveTo(w * .35, h * .45); x.lineTo(w * .65, h * .45); x.lineTo(w, h); x.lineTo(0, h); x.fill(); x.fillStyle = '#3a332c'; x.fillRect(0, 0, w * .3, h); x.fillRect(w * .7, 0, w * .3, h); for (let i = 0; i < 12; i++) { x.fillStyle = r() > .5 ? '#e9a23b' : '#b5482a'; x.fillRect(w * (.05 + r() * .18), h * (.1 + i * .07), w * .06, h * .04); x.fillRect(w * (.75 + r() * .18), h * (.1 + i * .07), w * .06, h * .04); } for (let i = 0; i < 6; i++) { const px = w * (.38 + r() * .24), py = h * (.62 + r() * .3), s = h * .11 * (py / h); x.fillStyle = '#141210'; x.beginPath(); x.arc(px, py - s, s * .18, 0, 7); x.fill(); x.fillRect(px - s * .14, py - s * .8, s * .28, s * .8); } },
    arch() { x.fillStyle = '#e8e4dc'; x.fillRect(0, 0, w, h); for (let i = 0; i < 9; i++) { const yy = i * h / 8; x.fillStyle = i % 2 ? '#d2cbbd' : '#bfb6a4'; x.beginPath(); x.moveTo(0, yy); x.lineTo(w, yy + h * .18); x.lineTo(w, yy + h * .24); x.lineTo(0, yy + h * .06); x.fill(); } x.fillStyle = 'rgba(40,36,30,.35)'; x.beginPath(); x.moveTo(w * .6, 0); x.lineTo(w, 0); x.lineTo(w, h); x.lineTo(w * .2, h); x.fill(); },
    mono() { x.fillStyle = '#efe9df'; x.fillRect(0, 0, w, h); x.fillStyle = '#d9cfc0'; x.fillRect(0, h * .62, w, h * .38); x.fillStyle = 'rgba(60,50,40,.25)'; x.beginPath(); x.moveTo(w * .48, h * .62); x.lineTo(w * .95, h * .95); x.lineTo(w * .7, h * .98); x.lineTo(w * .44, h * .62); x.fill(); x.fillStyle = '#e3a008'; x.beginPath(); x.arc(w * .46, h * .5, w * .1, 0, 7); x.fill(); },
    aurora() { x.fillStyle = g(0, h, ['#020814', '#0b2233', '#061018']); x.fillRect(0, 0, w, h); for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(255,255,255,${r()})`; x.fillRect(r() * w, r() * h * .7, 1.2, 1.2); } x.globalCompositeOperation = 'lighter'; for (let b = 0; b < 3; b++) for (let t = 0; t < w; t += 3) { const yy = h * (.25 + b * .08) + Math.sin(t / w * 6 + b * 2) * h * .07, l = x.createLinearGradient(0, yy - h * .25, 0, yy); l.addColorStop(0, 'rgba(80,255,170,0)'); l.addColorStop(1, b === 1 ? 'rgba(150,90,255,.09)' : 'rgba(80,255,170,.1)'); x.fillStyle = l; x.fillRect(t, yy - h * .25, 3, h * .25); } x.globalCompositeOperation = 'source-over'; ridge(h * .82, h * .05, '#03070b'); },
    portrait() { x.fillStyle = g(0, h, ['#3d4f4a', '#1f2a28']); x.fillRect(0, 0, w, h); const l = x.createRadialGradient(w * .3, h * .2, 10, w * .3, h * .2, w); l.addColorStop(0, 'rgba(255,220,170,.35)'); l.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = l; x.fillRect(0, 0, w, h); x.fillStyle = '#2a1d17'; x.beginPath(); x.ellipse(w * .5, h * .4, w * .17, h * .15, 0, 0, 7); x.fill(); x.fillStyle = '#8a5a3c'; x.beginPath(); x.ellipse(w * .5, h * .43, w * .13, h * .12, 0, 0, 7); x.fill(); x.fillStyle = '#c7861f'; x.beginPath(); x.moveTo(w * .15, h); x.quadraticCurveTo(w * .5, h * .5, w * .85, h); x.fill(); },
  };
  K[kind]();
  const d = x.getImageData(0, 0, w, h), p = d.data; for (let i = 0; i < p.length; i += 4) { const n = (r() - .5) * 16; p[i] += n; p[i + 1] += n; p[i + 2] += n; } x.putImageData(d, 0, 0);
  return c.toDataURL('image/jpeg', .85);
}
const now = Date.now(), users = { wanjiru: 'Wanjiru Kamau', tomas: 'Tomás Reyes', amani: 'Amani Otieno', lea: 'Léa Martin', kofi: 'Kofi Asante', mira: 'Mira Sato', ingrid: 'Ingrid Holm', nia: 'Nia Wekesa' };
const C = [
  ['Alpine dusk', 'peaks', 900, 1200, 'nature', 'wanjiru', 'Dolomites, Italy', 'Nikon Z7 II', 'f/8', '1/125', '100', '24mm', ['mountains', 'sunset']],
  ['Harbour lights', 'city', 900, 680, 'night', 'tomas', 'Lisbon, Portugal', 'Sony A7 IV', 'f/1.8', '1/60', '3200', '35mm', ['city', 'skyline']],
  ['Fog line', 'fog', 900, 1300, 'nature', 'amani', 'Aberdares, Kenya', 'Fujifilm X-T5', 'f/5.6', '1/320', '200', '56mm', ['fog', 'forest']],
  ['Low tide', 'sea', 900, 640, 'travel', 'lea', 'Diani, Kenya', 'Canon EOS R6', 'f/11', '1/500', '100', '16mm', ['ocean', 'beach']],
  ['Market lane', 'street', 900, 1250, 'street', 'kofi', 'Accra, Ghana', 'Leica Q2', 'f/2', '1/250', '800', '28mm', ['market', 'people']],
  ['Stair study', 'arch', 900, 1100, 'architecture', 'mira', 'Porto, Portugal', 'Ricoh GR III', 'f/4', '1/1000', '160', '18mm', ['stairs', 'shadow']],
  ['One amber dot', 'mono', 900, 900, 'minimal', 'mira', 'Studio', 'Fujifilm X100V', 'f/9', '1/160', '100', '23mm', ['minimal', 'still life']],
  ['Northern veil', 'aurora', 900, 1200, 'night', 'ingrid', 'Tromsø, Norway', 'Nikon Z6', 'f/2.8', '8s', '1600', '14mm', ['aurora', 'stars']],
  ['Erg Chebbi', 'dunes', 900, 620, 'travel', 'lea', 'Merzouga, Morocco', 'Sony A7R V', 'f/8', '1/800', '100', '70mm', ['desert', 'dunes']],
  ['Window light', 'portrait', 900, 1150, 'portraits', 'nia', 'Kampala, Uganda', 'Nikon Z f', 'f/1.4', '1/200', '400', '50mm', ['portrait', 'window']],
  ['Rush hour', 'city', 900, 1200, 'architecture', 'amani', 'Nairobi, Kenya', 'Fujifilm X-T4', 'f/4', '1/30', '1600', '23mm', ['city', 'towers']],
  ['Ridge after rain', 'peaks', 900, 600, 'nature', 'wanjiru', 'Patagonia, Chile', 'Fujifilm GFX 50S', 'f/11', '1/200', '64', '45mm', ['mountains', 'dusk']],
];
let seq = 0, me = null;
const id12 = () => ('DemoPhoto' + String(++seq).padStart(3, '0')).slice(0, 12);
const photos = C.map((d, i) => { const src = paint(d[1], d[2], d[3], i * 977 + 13); return { id: id12(), title: d[0], description: '', category: d[4], location: d[6], camera: d[7], lens: '', aperture: d[8], shutter: d[9], iso: d[10], focal: d[11], color: '', width: d[2] * 4, height: d[3] * 4, likes: 40 + ((i * 37) % 300), downloads: 300 + ((i * 131) % 2400), createdAt: now - i * 864e5 * 2, user: { username: d[5], displayName: users[d[5]] }, thumb: src, display: src, original: src, status: 'approved', tags: d[12], likedBy: new Set() }; });
const KINDS = ['peaks', 'sea', 'fog', 'city', 'dunes', 'aurora', 'street', 'arch', 'portrait', 'mono'], DIMS = [[900, 1200], [900, 640], [900, 1100], [900, 900], [900, 1300], [900, 700]];
const web = Array.from({ length: 18 }, (_, i) => { const [w, h] = DIMS[i % DIMS.length], src = paint(KINDS[i % KINDS.length], w, h, 5000 + i * 31); return { id: 'demo:' + i, source: 'demo', thumb: src, display: src, width: w * 4, height: h * 4, color: '', alt: 'Sample frame ' + (i + 1), author: ['Sample Studio', 'Field Notes', 'Night Shift'][i % 3], authorUrl: null, sourceUrl: null }; });
const pub = p => { const { likedBy, ...rest } = p; return { ...rest, liked: me ? likedBy.has(me.username) : false }; };
const J = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json' } });
const E = (s, m) => J({ error: { message: m } }, s);
const realFetch = window.fetch.bind(window);
window.fetch = async (input, opt = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url, location.href);
  if (!url.pathname.startsWith('/api/')) return realFetch(input, opt);
  await new Promise(r => setTimeout(r, 120));
  const m = (opt.method || 'GET').toUpperCase(), p = url.pathname, q = url.searchParams, body = opt.body ? JSON.parse(opt.body) : {};
  if (p === '/api/config') return J({ providers: ['demo'], categories: ['nature', 'landscapes', 'mountains', 'ocean', 'sky', 'flowers', 'plants', 'animals', 'wildlife', 'pets', 'street', 'city', 'architecture', 'interiors', 'travel', 'africa', 'culture', 'people', 'portraits', 'fashion', 'beauty', 'wedding', 'events', 'food', 'drinks', 'night', 'minimal', 'abstract', 'textures', 'black-and-white', 'film', 'aerial', 'macro', 'space', 'sports', 'fitness', 'cars', 'technology', 'business', 'art', 'music', 'health'], turnstileSiteKey: null, autoApprove: true, minLongEdge: 1200 });
  if (p === '/api/me' && m === 'GET') return J({ user: me });
  if (p === '/api/me' && m === 'PATCH') { me = { ...me, displayName: body.displayName, bio: body.bio }; return J({ user: me }); }
  if (p === '/api/me/password') return J({ ok: true });
  if (p === '/api/cover') { const c = photos[0]; return J({ cover: { ...web[1], display: photos[2].display, author: 'Amani Otieno', width: 3600, height: 5200 } }); }
  if (p === '/api/auth/register' || p === '/api/auth/login') { const u = String(body.username || '').toLowerCase(); if (!/^[a-z0-9_]{3,24}$/.test(u)) return E(400, 'Username must be 3–24 characters: letters, numbers and underscores.'); if (p.endsWith('register') && String(body.password || '').length < 10) return E(400, 'Password must be 10–128 characters.'); me = { id: 'demo', username: u, displayName: body.displayName || u, bio: '', role: 'admin' }; users[u] = me.displayName; return J({ user: me }, 201); }
  if (p === '/api/auth/logout') { me = null; return J({ ok: true }); }
  if (p === '/api/photos' && m === 'GET') {
    const page = +q.get('page') || 1, qq = (q.get('q') || '').toLowerCase(), cat = q.get('category');
    let list = photos.filter(x => x.status === 'approved' && (!cat || x.category === cat) && (!qq || [x.title, x.location, x.camera, x.user.displayName, ...x.tags].join(' ').toLowerCase().includes(qq)));
    if (q.get('sort') === 'popular') list = [...list].sort((a, b) => b.likes - a.likes);
    return J({ items: list.slice((page - 1) * 24, page * 24).map(pub), next: list.length > page * 24 ? page + 1 : null });
  }
  if (p === '/api/discover') { const page = +q.get('page') || 1; return J({ items: page > 1 ? [] : web, providers: ['demo'] }); }
  if (p === '/api/admin/queue') return J({ items: photos.filter(x => x.status === 'pending').map(x => ({ ...pub(x), reports: 0, reasons: '' })) });
  let mm;
  if ((mm = p.match(/^\/api\/photos\/(\w+)(\/like|\/report)?$/))) {
    const ph = photos.find(x => x.id === mm[1]); if (!ph) return E(404, 'Photo not found.');
    if (mm[2] === '/like') { if (!me) return E(401, 'Sign in to do that.'); const had = ph.likedBy.has(me.username); had ? ph.likedBy.delete(me.username) : ph.likedBy.add(me.username); ph.likes += had ? -1 : 1; return J({ liked: !had, likes: ph.likes }); }
    if (mm[2] === '/report') return J({ ok: true });
    if (m === 'DELETE') { photos.splice(photos.indexOf(ph), 1); return J({ ok: true }); }
    const mine = me && me.username === ph.user.username;
    return J({ photo: { ...pub(ph), canDelete: !!mine }, more: photos.filter(x => x.user.username === ph.user.username && x !== ph).slice(0, 6).map(pub) });
  }
  if ((mm = p.match(/^\/api\/users\/(\w+)$/))) {
    const u = mm[1]; if (!users[u]) return E(404, 'Photographer not found.'); const items = photos.filter(x => x.user.username === u);
    return J({ user: { username: u, displayName: users[u], bio: me?.username === u ? me.bio : 'Shooting light wherever it lands.', joined: now - 400 * 864e5, likes: items.reduce((a, b) => a + b.likes, 0), downloads: items.reduce((a, b) => a + b.downloads, 0) }, mine: me?.username === u, items: items.map(pub) });
  }
  return E(404, 'Not found.');
};
window.__LEMI_DEMO__ = {
  async upload(fd, onProgress) {
    for (let i = 1; i <= 10; i++) { await new Promise(r => setTimeout(r, 80)); onProgress(i / 10); }
    const display = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(fd.get('display')); });
    const bmp = await createImageBitmap(fd.get('original'));
    const ph = { id: id12(), title: fd.get('title'), description: fd.get('description'), category: fd.get('category'), location: fd.get('location'), camera: fd.get('camera'), lens: fd.get('lens'), aperture: fd.get('aperture'), shutter: fd.get('shutter'), iso: fd.get('iso'), focal: fd.get('focal'), color: fd.get('color'), width: bmp.width, height: bmp.height, likes: 0, downloads: 0, createdAt: Date.now(), user: { username: me.username, displayName: me.displayName }, thumb: display, display, original: display, status: 'approved', tags: String(fd.get('tags')).split(',').map(s => s.trim().toLowerCase()).filter(Boolean).slice(0, 10), likedBy: new Set() };
    photos.unshift(ph); return { id: ph.id, status: 'approved' };
  },
};
})();
