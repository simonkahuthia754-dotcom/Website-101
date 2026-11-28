// Darkroom front end. Vanilla JS, no build step.
// Security: every DOM node is built with createElement/textContent — no innerHTML anywhere —
// and every external link passes safeHref(). Works with the strict CSP (no inline script/style attrs from data).
(() => {
'use strict';
const DEMO = !!window.__DARKROOM_DEMO__;
const app = document.getElementById('app');
const S = { me: null, config: { providers: [], categories: [], turnstileSiteKey: null, minLongEdge: 1200 }, saved: null };

/* ---------- DOM helpers ---------- */
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
const ICONS = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5',
  heart: 'M12 20s-7-4.4-9-8.8C1.6 7.9 3.8 4.5 7.2 4.5c1.9 0 3.3 1 4.8 2.7 1.5-1.7 2.9-2.7 4.8-2.7 3.4 0 5.6 3.4 4.2 6.7C19 15.6 12 20 12 20z',
  down: 'M12 4v11M7 10l5 5 5-5M5 20h14', up: 'M12 20V9M7 14l5-5 5 5M5 4h14',
  x: 'M6 6l12 12M18 6L6 18', l: 'M15 5l-7 7 7 7', r: 'M9 5l7 7-7 7',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z', link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5', ext: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
};
function icon(name, size = 18, fill = false) {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  for (const [k, v] of Object.entries({ width: size, height: size, viewBox: '0 0 24 24', fill: fill ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': fill ? 0 : 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(k, v);
  p.setAttribute('d', ICONS[name]); s.append(p); return s;
}
const logoMark = () => { const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'); s.setAttribute('width', 28); s.setAttribute('height', 28); s.setAttribute('viewBox', '0 0 28 28'); s.setAttribute('aria-hidden', 'true');
  const c1 = document.createElementNS(NS, 'circle'); c1.setAttribute('cx', 14); c1.setAttribute('cy', 14); c1.setAttribute('r', 10.5); c1.setAttribute('fill', 'none'); c1.setAttribute('stroke', 'currentColor'); c1.setAttribute('stroke-width', 3);
  const c2 = document.createElementNS(NS, 'circle'); c2.setAttribute('cx', 14); c2.setAttribute('cy', 14); c2.setAttribute('r', 4); c2.setAttribute('fill', 'var(--amber)'); s.append(c1, c2); return s; };

// Only https links to known photo sites leave the app.
const EXT = ['unsplash.com', 'pexels.com', 'pixabay.com'];
function safeHref(u) { try { const x = new URL(u); return x.protocol === 'https:' && EXT.some(d => x.hostname === d || x.hostname.endsWith('.' + d)) ? x.href : null; } catch { return null; } }
function safeImg(u) { if (typeof u !== 'string') return ''; if (u.startsWith('/media/') || u.startsWith('data:image/') || u.startsWith('blob:')) return u; try { const x = new URL(u); return x.protocol === 'https:' && ['images.unsplash.com', 'images.pexels.com', 'pixabay.com', 'cdn.pixabay.com'].includes(x.hostname) ? x.href : ''; } catch { return ''; } }
const extLink = (href, ...kids) => { const s = safeHref(href); return s ? h('a', { href: s, target: '_blank', rel: 'noopener noreferrer nofollow' }, ...kids) : h('span', null, ...kids); };

const hue = s => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
const avatar = (name, cls = '') => h('span', { class: 'avatar ' + cls, style: { background: `hsl(${hue(name)} 38% 42%)` }, 'aria-hidden': 'true' }, (String(name).trim()[0] || '?'));
const fmt = n => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n));
const date = t => new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const SRC = { unsplash: 'Unsplash', pexels: 'Pexels', pixabay: 'Pixabay', demo: 'Sample', community: 'Darkroom' };

let toastT;
function toast(msg) { let t = document.querySelector('.toast'); if (!t) { t = h('div', { class: 'toast', role: 'status' }); document.body.append(t); } t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 2600); }

/* ---------- API ---------- */
async function api(path, { method = 'GET', body } = {}) {
  const opt = { method, credentials: 'same-origin', headers: { 'x-darkroom': '1', accept: 'application/json' } };
  if (body !== undefined) { opt.headers['content-type'] = 'application/json'; opt.body = JSON.stringify(body); }
  let r; try { r = await fetch(path, opt); } catch { throw new Error('Can’t reach Darkroom. Check your connection.'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error?.message || 'Something went wrong. Try again.'), { code: d.error?.code, status: r.status });
  return d;
}
// XHR for uploads so we can show progress.
function upload(form, onProgress) {
  if (DEMO) return window.__DARKROOM_DEMO__.upload(form, onProgress);
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest(); x.open('POST', '/api/photos'); x.setRequestHeader('x-darkroom', '1'); x.responseType = 'json';
    x.upload.onprogress = e => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => (x.status < 300 ? res(x.response) : rej(new Error(x.response?.error?.message || 'Upload failed. Try again.')));
    x.onerror = () => rej(new Error('Upload failed. Check your connection.'));
    x.send(form);
  });
}

/* ---------- Turnstile (only when a site key is configured) ---------- */
let tsLoad;
function turnstile(box) {
  const key = S.config.turnstileSiteKey; let token = '';
  if (!key || DEMO) return { get: () => '', reset() {} };
  tsLoad ??= new Promise((res, rej) => { const s = h('script', { src: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', async: true }); s.onload = res; s.onerror = rej; document.head.append(s); });
  let wid;
  tsLoad.then(() => { wid = window.turnstile.render(box, { sitekey: key, theme: 'auto', callback: t => (token = t), 'expired-callback': () => (token = '') }); }).catch(() => (box.textContent = 'Human check failed to load. Refresh the page.'));
  return { get: () => token, reset() { token = ''; try { window.turnstile.reset(wid); } catch {} } };
}

/* ---------- Router ---------- */
let path = DEMO ? '/' : location.pathname + location.search, cleanup = [];
function go(p, replace) { if (DEMO) path = p; else (replace ? history.replaceState : history.pushState).call(history, null, '', p), path = location.pathname + location.search; render(); window.scrollTo(0, 0); }
function link(p, props, ...kids) { return h('a', { href: DEMO ? '#' : p, ...props, onclick: e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); go(p); } }, ...kids); }
if (!DEMO) addEventListener('popstate', () => { path = location.pathname + location.search; render(); });
const qp = k => new URL(path, 'https://x').searchParams.get(k) || '';

const ROUTES = [
  [/^\/$/, () => home()], [/^\/c\/([a-z]+)$/, m => home(m[1])], [/^\/s$/, () => searchPage(qp('q'))],
  [/^\/p\/([A-Za-z0-9]{12})$/, m => photoPage(m[1])], [/^\/u\/([a-z0-9_]{3,24})$/, m => profilePage(m[1])],
  [/^\/upload$/, () => uploadPage()], [/^\/login$/, () => authPage('login')], [/^\/join$/, () => authPage('join')],
  [/^\/settings$/, () => settingsPage()], [/^\/admin$/, () => adminPage()], [/^\/license$/, () => licensePage()],
];
function render() {
  cleanup.forEach(f => f()); cleanup = [];
  closeLightbox();
  const p = new URL(path, 'https://x').pathname;
  let view; for (const [re, fn] of ROUTES) { const m = p.match(re); if (m) { view = fn(m); break; } }
  app.replaceChildren(...(DEMO ? [h('div', { class: 'demo-banner' }, 'PREVIEW — sample frames and a simulated server. Deploy to Cloudflare for the real thing.')] : []), header(), h('main', { id: 'main' }, view || notFound()), footer());
}

/* ---------- Chrome ---------- */
function setTheme(t) { const r = document.documentElement; const dark = t === 'dark'; r.dataset.theme = t; try { localStorage.setItem('dr-theme', t); } catch {} return dark; }
const isDark = () => document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
function searchBox(big, initial = '') {
  const inp = h('input', { type: 'search', name: 'q', placeholder: big ? 'Search mountains, streets, faces, film…' : 'Search photos', 'aria-label': 'Search photos', value: initial, maxlength: 80, autocomplete: 'off' });
  return h('form', { class: 'sbox', role: 'search', onsubmit: e => { e.preventDefault(); const q = inp.value.trim(); if (q) go('/s?q=' + encodeURIComponent(q)); } }, icon('search'), inp);
}
function header() {
  const themeBtn = h('button', { class: 'btn bare icon', 'aria-label': 'Toggle dark mode', title: 'Toggle dark mode', onclick: () => { setTheme(isDark() ? 'light' : 'dark'); themeBtn.replaceChildren(icon(isDark() ? 'sun' : 'moon')); } }, icon(isDark() ? 'sun' : 'moon'));
  let acct;
  if (S.me) {
    const pop = h('div', { class: 'menu-pop', hidden: true, role: 'menu' },
      h('div', { class: 'who' }, 'Signed in as ', h('b', { text: '@' + S.me.username })),
      link('/u/' + S.me.username, { role: 'menuitem' }, 'Your photos'), link('/settings', { role: 'menuitem' }, 'Settings'),
      S.me.role === 'admin' ? link('/admin', { role: 'menuitem' }, 'Moderation queue') : null,
      h('button', { role: 'menuitem', onclick: async () => { await api('/api/auth/logout', { method: 'POST' }).catch(() => {}); S.me = null; toast('Signed out'); go('/'); } }, 'Sign out'));
    const btn = h('button', { class: 'btn bare icon', 'aria-label': 'Account menu', 'aria-haspopup': 'menu', onclick: e => { e.stopPropagation(); pop.hidden = !pop.hidden; } }, avatar(S.me.displayName));
    const close = () => (pop.hidden = true); document.addEventListener('click', close); cleanup.push(() => document.removeEventListener('click', close));
    acct = h('div', { class: 'menu' }, btn, pop);
  } else acct = link('/login', { class: 'btn bare' }, 'Sign in');
  return h('header', { class: 'hd' }, h('div', { class: 'wrap' },
    link('/', { class: 'logo', 'aria-label': 'Darkroom home' }, logoMark(), h('span', null, 'Darkroom')),
    searchBox(false, path.startsWith('/s') ? qp('q') : ''),
    h('nav', { class: 'nav', 'aria-label': 'Main' }, themeBtn, acct, link(S.me ? '/upload' : '/join', { class: 'btn amber', 'aria-label': 'Submit a photo' }, icon('up'), h('span', { class: 't' }, 'Submit')))));
}
function footer() {
  const prov = S.config.providers.map(p => SRC[p]);
  return h('footer', { class: 'ft' }, h('div', { class: 'wrap' },
    h('div', null, h('b', null, 'Darkroom'), h('div', null, 'Free photos, credited to the people who made them.')),
    h('div', null, link('/license', null, 'License'), ' · ', prov.length ? `Web picks via ${prov.join(', ')}` : 'Community photos', ' · © ', new Date().getFullYear())));
}
function notFound() { return h('div', { class: 'wrap empty' }, h('h3', null, 'Nothing developed here'), h('p', null, 'That page doesn’t exist or was taken down.'), link('/', { class: 'btn ink' }, 'Back to photos')); }

/* ---------- Items & grid ---------- */
// Normalise community photos and web picks into one card model.
const fromCommunity = p => ({ key: 'c:' + p.id, kind: 'community', thumb: p.thumb, display: p.display, w: p.width, h: p.height, color: p.color, alt: p.title, author: p.user.displayName, username: p.user.username, href: '/p/' + p.id, status: p.status, id: p.id, liked: p.liked, original: p.original });
const fromWeb = x => ({ key: x.id, kind: 'web', source: x.source, thumb: x.thumb, display: x.display, w: x.width, h: x.height, color: x.color, alt: x.alt || 'Photo', author: x.author, authorUrl: x.authorUrl, sourceUrl: x.sourceUrl, rawId: x.id.split(':')[1] });

function grid() {
  const el = h('div', { class: 'grid' }), items = [];
  let cols = 0, colEls = [], heights = [];
  const count = () => { const w = el.clientWidth || innerWidth; return w < 560 ? 2 : w < 1100 ? 3 : 4; };
  function place(it, i) { let c = heights.indexOf(Math.min(...heights)); colEls[c].append(card(it, i)); heights[c] += it.h / it.w + 0.05; }
  function layout() { cols = count(); colEls = Array.from({ length: cols }, () => h('div', { class: 'col' })); heights = Array(cols).fill(0); el.replaceChildren(...colEls); items.forEach(place); }
  const ro = new ResizeObserver(() => { if (count() !== cols) layout(); }); ro.observe(el); cleanup.push(() => ro.disconnect());
  layout();
  return { el, items, add(list) { for (const it of list) { if (items.some(x => x.key === it.key)) continue; items.push(it); place(it, items.length - 1); } }, clear() { items.length = 0; layout(); } };
  function card(it, i) {
    const img = h('img', { alt: it.alt, loading: 'lazy', decoding: 'async', src: safeImg(it.thumb), referrerpolicy: 'no-referrer' });
    img.onload = () => img.classList.add('in');
    const ph = h('div', { class: 'ph', style: { aspectRatio: `${Math.max(1, it.w)} / ${Math.max(1, it.h)}`, background: /^#[0-9a-f]{6}$/i.test(it.color || '') ? it.color : 'var(--sunk)' } }, img);
    const tr = h('div', { class: 'tr' });
    if (it.status && it.status !== 'approved') tr.append(h('span', { class: 'badge ' + it.status }, it.status === 'pending' ? 'In review' : 'Rejected'));
    if (it.kind === 'community') tr.append(h('button', { class: 'pill', 'aria-label': 'Like', 'aria-pressed': String(!!it.liked), onclick: e => { e.stopPropagation(); like(it, e.currentTarget); } }, icon('heart', 16, true)));
    tr.append(h('button', { class: 'pill', 'aria-label': 'Download', onclick: e => { e.stopPropagation(); download(it); } }, icon('down', 16)));
    const ov = h('div', { class: 'ov' }, tr, h('div', { class: 'bl' }, h('span', { class: 'by' }, avatar(it.author), h('span', { text: it.author })), h('span', { class: 'src' }, SRC[it.source || 'community'])));
    const open = () => (it.kind === 'community' ? go(it.href) : openLightbox(items.filter(x => x.kind === 'web'), items.filter(x => x.kind === 'web').indexOf(it)));
    return h('div', { class: 'card', role: 'link', tabindex: 0, 'aria-label': `${it.alt} by ${it.author}`, onclick: open, onkeydown: e => { if (e.key === 'Enter') open(); } }, ph, ov);
  }
}
function feed(g, loader) {
  // Infinite scroll with a manual fallback button.
  let page = 1, busy = false, done = false;
  const btn = h('button', { class: 'btn', onclick: () => more() }, 'Load more'), box = h('div', { class: 'more' }, btn);
  async function more() {
    if (busy || done) return; busy = true; btn.disabled = true; btn.textContent = 'Loading…';
    try { const { items, next } = await loader(page); g.add(items); page++; done = !next || !items.length; }
    catch (e) { toast(e.message); }
    finally { busy = false; btn.disabled = false; btn.textContent = 'Load more'; box.hidden = done; }
  }
  const io = new IntersectionObserver(es => es[0].isIntersecting && more(), { rootMargin: '800px' });
  io.observe(box); cleanup.push(() => io.disconnect());
  return { box, more, reset() { page = 1; done = false; box.hidden = false; g.clear(); return more(); } };
}
async function like(it, btn) {
  if (!S.me) { toast('Sign in to like photos'); return go('/login'); }
  try { const r = await api(`/api/photos/${it.id}/like`, { method: 'POST' }); it.liked = r.liked; btn?.setAttribute('aria-pressed', String(r.liked)); toast(r.liked ? 'Added to your likes' : 'Like removed'); return r; }
  catch (e) { toast(e.message); }
}
async function download(it) {
  if (DEMO) return toast('Downloads work on the deployed site.');
  if (it.kind === 'community') { const a = h('a', { href: it.original + '?dl=1', download: '' }); document.body.append(a); a.click(); a.remove(); return; }
  if (it.source === 'unsplash') { // Unsplash requires triggering its download endpoint
    try { const { url } = await api(`/api/discover/unsplash/${encodeURIComponent(it.rawId)}/download`, { method: 'POST' }); const s = safeHref(url) || safeImg(url); if (s) window.open(s, '_blank', 'noopener'); return; } catch (e) { return toast(e.message); }
  }
  const s = safeHref(it.sourceUrl); if (s) window.open(s, '_blank', 'noopener'); else toast('Download isn’t available for this photo.');
}

/* ---------- Lightbox for web picks ---------- */
let lbEl = null, lbKey = null;
function closeLightbox() { if (!lbEl) return; lbEl.remove(); lbEl = null; document.body.style.overflow = ''; removeEventListener('keydown', lbKey); }
function openLightbox(list, i) {
  closeLightbox(); const it = list[i]; if (!it) return;
  const img = h('img', { src: safeImg(it.display), alt: it.alt, referrerpolicy: 'no-referrer' });
  const src = SRC[it.source];
  lbEl = h('div', { class: 'lb', role: 'dialog', 'aria-modal': 'true', 'aria-label': it.alt },
    h('div', { class: 'lb-top' },
      h('div', { class: 'by' }, avatar(it.author), h('div', null, h('b', null, extLink(it.authorUrl, it.author)), h('small', null, 'on ', extLink(it.sourceUrl, src)))),
      h('div', { class: 'acts' },
        it.sourceUrl ? extLink(it.sourceUrl, h('span', { class: 'btn' }, icon('ext', 16), `View on ${src}`)) : null,
        h('button', { class: 'btn amber', onclick: () => download(it) }, icon('down', 16), 'Download'),
        h('button', { class: 'btn icon', 'aria-label': 'Close', onclick: closeLightbox }, icon('x')))),
    h('div', { class: 'lb-stage', onclick: e => { if (e.target === e.currentTarget) closeLightbox(); } }, img,
      i > 0 ? h('button', { class: 'lb-nav p', 'aria-label': 'Previous photo', onclick: () => openLightbox(list, i - 1) }, icon('l')) : null,
      i < list.length - 1 ? h('button', { class: 'lb-nav n', 'aria-label': 'Next photo', onclick: () => openLightbox(list, i + 1) }, icon('r')) : null),
    h('div', { class: 'lb-foot' }, h('span', { text: it.alt }), h('span', null, `Photo by ${it.author} on ${src}. Free to use under the ${src} License.`)));
  lbKey = e => { if (e.key === 'Escape') closeLightbox(); if (e.key === 'ArrowLeft' && i > 0) openLightbox(list, i - 1); if (e.key === 'ArrowRight' && i < list.length - 1) openLightbox(list, i + 1); };
  addEventListener('keydown', lbKey); document.body.style.overflow = 'hidden'; document.body.append(lbEl);
  lbEl.querySelector('.btn.amber').focus();
}

/* ---------- Pages ---------- */
function hero() {
  const img = h('img', { alt: '', referrerpolicy: 'no-referrer' }), edge = h('div', { class: 'wrap' }, h('span', { class: 'fr' }, '▸ 01A'), h('span', null, 'Darkroom commons'));
  img.onload = () => img.classList.add('in');
  api('/api/cover').then(({ cover: c }) => {
    if (!c) return; img.src = safeImg(c.display); img.alt = c.alt || '';
    edge.replaceChildren(h('span', { class: 'fr' }, '▸ 01A'), h('span', null, 'Cover: ', extLink(c.authorUrl, c.author), ' / ', extLink(c.sourceUrl, SRC[c.source])), h('span', null, `${c.width}×${c.height}`), h('span', null, 'Free to use'));
  }).catch(() => {});
  return h('section', { class: 'hero' }, img,
    h('div', { class: 'wrap' }, h('h1', null, 'Every frame, ', h('em', null, 'free'), ' to use.'), h('p', null, 'High-resolution photos from photographers everywhere. Upload your own, credit yourself, share how you shot it.'), searchBox(true)),
    h('div', { class: 'edge' }, edge));
}
function catRail(active, onPick) {
  return h('div', { class: 'rail', role: 'toolbar', 'aria-label': 'Categories' },
    ['all', ...S.config.categories].map(c => h('button', { class: 'chip', 'aria-pressed': String((active || 'all') === c), onclick: () => onPick(c === 'all' ? '' : c) }, c === 'all' ? 'All' : c)));
}
function home(cat = '') {
  const hasWeb = S.config.providers.length > 0;
  let tab = sessionStorage.getItem('dr-tab') || 'community', sort = 'new';
  const g = grid();
  const loaders = {
    community: page => api(`/api/photos?page=${page}&sort=${sort}${cat ? '&category=' + cat : ''}`).then(d => ({ items: d.items.map(fromCommunity), next: d.next })),
    web: page => api(`/api/discover?page=${page}${cat ? '&q=' + encodeURIComponent(cat) : ''}`).then(d => ({ items: d.items.map(fromWeb), next: d.items.length ? page + 1 : null })),
  };
  if (!hasWeb) tab = 'community';
  const f = feed(g, p => loaders[tab](p).then(async r => {
    if (tab === 'community' && p === 1 && !r.items.length && hasWeb) { tab = 'web'; syncTabs(); return loaders.web(p); } // empty commons → show web picks
    if (!r.items.length && p === 1) g.el.replaceChildren(h('div', { class: 'empty' }, h('h3', null, 'The commons is empty'), h('p', null, 'Be the first to submit a photo.'), link(S.me ? '/upload' : '/join', { class: 'btn amber' }, 'Submit a photo')));
    return r;
  }));
  const tabBtns = [['community', 'Community'], ...(hasWeb ? [['web', 'Web picks']] : [])].map(([k, label]) => h('button', { role: 'tab', 'aria-selected': String(tab === k), onclick: () => { tab = k; sessionStorage.setItem('dr-tab', k); syncTabs(); f.reset(); } }, label));
  const sortBox = h('div', { class: 'sortsel' }, [['new', 'Latest'], ['popular', 'Popular']].map(([k, l]) => h('button', { class: 'chip', 'aria-pressed': String(sort === k), onclick: e => { sort = k; sortBox.querySelectorAll('.chip').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); f.reset(); } }, l)));
  function syncTabs() { tabBtns.forEach((b, i) => b.setAttribute('aria-selected', String(['community', 'web'][i] === tab))); sortBox.hidden = tab !== 'community'; }
  syncTabs(); f.more();
  return h('div', null, cat ? null : hero(), h('div', { class: 'wrap' },
    cat ? h('div', { class: 'prof' }, h('div', null, h('div', { class: 'eyebrow' }, 'Category'), h('h1', { text: cat }))) : null,
    h('div', { class: 'bar2' }, h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Photo sources' }, tabBtns), sortBox),
    catRail(cat, c => go(c ? '/c/' + c : '/')), h('div', { style: { height: '14px' } }), g.el, f.box));
}
function searchPage(q) {
  const comm = grid(), web = grid(), hasWeb = S.config.providers.length > 0;
  const head = h('div', { class: 'prof' }, h('div', null, h('div', { class: 'eyebrow' }, 'Search'), h('h1', { text: q || 'Search' })));
  const commSect = h('section', null, h('h2', { class: 'sect' }, 'From the community'), comm.el);
  const fc = feed(comm, p => api(`/api/photos?q=${encodeURIComponent(q)}&page=${p}`).then(d => { if (p === 1 && !d.items.length) commSect.hidden = true; return { items: d.items.map(fromCommunity), next: d.next }; }));
  const parts = [head, commSect, fc.box];
  if (hasWeb) {
    const fw = feed(web, p => api(`/api/discover?q=${encodeURIComponent(q)}&page=${p}`).then(d => ({ items: d.items.map(fromWeb), next: d.items.length ? p + 1 : null })));
    parts.push(h('section', null, h('h2', { class: 'sect' }, 'From around the web'), web.el), fw.box); fw.more();
  }
  if (q) fc.more();
  return h('div', { class: 'wrap' }, parts);
}
function photoPage(id) {
  const root = h('div', { class: 'wrap' }, h('div', { class: 'skel', style: { height: '70vh', marginTop: '20px' } }));
  api('/api/photos/' + id).then(({ photo: p, more }) => {
    const it = fromCommunity(p), likeBtn = h('button', { class: 'btn' + (p.liked ? ' on' : ''), 'aria-pressed': String(!!p.liked) }, icon('heart', 16, true), h('span', { text: fmt(p.likes) }));
    likeBtn.onclick = async () => { const r = await like(it); if (r) { likeBtn.classList.toggle('on', r.liked); likeBtn.setAttribute('aria-pressed', String(r.liked)); likeBtn.lastChild.textContent = fmt(r.likes); } };
    const share = h('button', { class: 'btn icon', 'aria-label': 'Copy link', title: 'Copy link', onclick: async () => { try { await navigator.clipboard.writeText(location.origin + '/p/' + p.id); toast('Link copied'); } catch { toast('Copy failed. Use the address bar.'); } } }, icon('link', 16));
    const reportBox = h('form', { class: 'report', hidden: true }), reason = h('input', { class: 'inp', maxlength: 300, placeholder: 'What’s wrong with this photo?', 'aria-label': 'Report reason', required: true });
    reportBox.append(reason, h('button', { class: 'btn danger' }, 'Send report'));
    reportBox.onsubmit = async e => { e.preventDefault(); try { await api(`/api/photos/${p.id}/report`, { method: 'POST', body: { reason: reason.value } }); reportBox.replaceChildren(h('div', { class: 'okmsg' }, 'Thanks. A moderator will review it.')); } catch (er) { toast(er.message); } };
    const del = p.canDelete ? h('button', { class: 'btn danger' }, icon('trash', 16), 'Delete') : null;
    if (del) { let armed = 0; del.onclick = async () => { if (Date.now() - armed > 4000) { armed = Date.now(); del.lastChild.textContent = 'Tap again to delete'; return; } try { await api('/api/photos/' + p.id, { method: 'DELETE' }); toast('Photo deleted'); go('/u/' + p.user.username); } catch (e) { toast(e.message); } }; }
    const img = h('img', { src: safeImg(p.display), alt: p.title, width: p.width, height: p.height });
    const kv = [['Camera', p.camera], ['Lens', p.lens], ['Focal length', p.focal], ['Aperture', p.aperture], ['Shutter', p.shutter], ['ISO', p.iso], ['Dimensions', `${p.width} × ${p.height}`], ['Category', p.category]].filter(([, v]) => v);
    const moreG = grid(); moreG.add(more.map(fromCommunity));
    root.replaceChildren(
      h('div', { class: 'pp-top' }, link('/u/' + p.user.username, { class: 'by' }, avatar(p.user.displayName), h('div', null, h('b', { text: p.user.displayName }), h('small', { text: '@' + p.user.username }))),
        h('div', { class: 'acts' }, p.status && p.status !== 'approved' ? h('span', { class: 'badge ' + p.status }, p.status === 'pending' ? 'In review' : 'Rejected') : null, likeBtn, share,
          S.me && !p.canDelete ? h('button', { class: 'btn icon', 'aria-label': 'Report photo', title: 'Report', onclick: () => (reportBox.hidden = !reportBox.hidden) }, icon('flag', 16)) : null, del,
          h('button', { class: 'btn amber', onclick: () => download(it) }, icon('down', 16), 'Download free'))),
      h('div', { class: 'stage', style: { background: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : 'var(--sunk)' } }, img), reportBox,
      h('div', { class: 'pp-meta' },
        h('div', null, h('h1', { text: p.title }), p.description ? h('p', { class: 'desc', text: p.description }) : null,
          h('div', { class: 'facts' }, h('div', null, h('span', { class: 'eyebrow' }, 'Likes'), h('b', { text: fmt(p.likes) })), h('div', null, h('span', { class: 'eyebrow' }, 'Downloads'), h('b', { text: fmt(p.downloads) })),
            h('div', null, h('span', { class: 'eyebrow' }, 'Published'), h('b', { text: date(p.createdAt) })), p.location ? h('div', null, h('span', { class: 'eyebrow' }, 'Location'), h('b', { text: p.location })) : null),
          p.tags.length ? h('div', { class: 'tags' }, p.tags.map(t => link('/s?q=' + encodeURIComponent(t), { class: 'chip' }, t))) : null),
        h('aside', { class: 'strip', 'aria-label': 'Camera settings' }, h('div', { class: 'eyebrow' }, h('span', null, '▸ Exposure data'), h('span', { text: 'DR-' + p.id.slice(0, 6).toUpperCase() })),
          h('dl', null, kv.map(([k, v]) => h('div', null, h('dt', { text: k }), h('dd', { text: v })))))),
      more.length ? h('section', null, h('h2', { class: 'sect' }, `More from ${p.user.displayName}`), moreG.el) : null);
    document.title = `${p.title} by ${p.user.displayName} · Darkroom`;
  }).catch(e => root.replaceChildren(e.status === 404 ? notFound() : h('div', { class: 'empty' }, h('p', { text: e.message }))));
  return root;
}
function profilePage(username) {
  const root = h('div', { class: 'wrap' }, h('div', { class: 'skel', style: { height: '160px', marginTop: '40px' } }));
  api('/api/users/' + username).then(({ user: u, mine, items }) => {
    const g = grid(); g.add(items.map(fromCommunity));
    root.replaceChildren(h('div', { class: 'prof' }, avatar(u.displayName, 'lg'), h('div', { style: { minWidth: 0, flex: 1 } },
      h('h1', { text: u.displayName }), h('div', { class: 'eyebrow', text: '@' + u.username + ' · joined ' + date(u.joined) }), u.bio ? h('p', { text: u.bio }) : null,
      h('div', { class: 'facts' }, h('div', null, h('span', { class: 'eyebrow' }, 'Photos'), h('b', { text: String(items.filter(i => !i.status || i.status === 'approved').length) })), h('div', null, h('span', { class: 'eyebrow' }, 'Likes'), h('b', { text: fmt(u.likes) })), h('div', null, h('span', { class: 'eyebrow' }, 'Downloads'), h('b', { text: fmt(u.downloads) })))),
      mine ? h('div', { class: 'acts' }, link('/settings', { class: 'btn' }, 'Edit profile'), link('/upload', { class: 'btn amber' }, icon('up', 16), 'Submit')) : null),
      items.length ? g.el : h('div', { class: 'empty' }, h('h3', null, 'No photos yet'), h('p', null, mine ? 'Your submissions will show up here.' : 'Check back soon.')));
    document.title = `${u.displayName} · Darkroom`;
  }).catch(e => root.replaceChildren(e.status === 404 ? notFound() : h('div', { class: 'empty' }, h('p', { text: e.message }))));
  return root;
}
function errBox() { const e = h('div', { class: 'err', role: 'alert', hidden: true }); return { el: e, show(m) { e.textContent = m; e.hidden = false; }, hide() { e.hidden = true; } }; }
function field(label, input, hint) { const id = 'f-' + Math.random().toString(36).slice(2, 8); input.id = id; return h('div', { class: 'fld' }, h('label', { for: id, text: label }), input, hint ? h('span', { class: 'hint', text: hint }) : null); }
function authPage(mode) {
  if (S.me) { setTimeout(() => go('/', true)); return h('div'); }
  const join = mode === 'join', err = errBox(), tsBox = h('div', { class: 'ts' }), ts = turnstile(tsBox);
  const u = h('input', { class: 'inp', autocomplete: 'username', required: true, maxlength: 24, autocapitalize: 'none', spellcheck: 'false' });
  const n = h('input', { class: 'inp', autocomplete: 'name', maxlength: 40 });
  const pw = h('input', { class: 'inp', type: 'password', autocomplete: join ? 'new-password' : 'current-password', required: true, minlength: join ? 10 : 1, maxlength: 128 });
  const btn = h('button', { class: 'btn ink', style: { width: '100%', height: '46px' } }, join ? 'Create account' : 'Sign in');
  const form = h('form', { onsubmit: async e => {
    e.preventDefault(); err.hide(); btn.disabled = true;
    try { const { user } = await api(join ? '/api/auth/register' : '/api/auth/login', { method: 'POST', body: { username: u.value, displayName: n.value, password: pw.value, turnstile: ts.get() } }); S.me = user; toast(join ? 'Welcome to Darkroom' : 'Signed in'); go(join ? '/upload' : '/'); }
    catch (x) { err.show(x.message); ts.reset(); } finally { btn.disabled = false; }
  } }, err.el, field('Username', u, join ? '3–24 characters: letters, numbers, underscores.' : null), join ? field('Name shown on your photos', n) : null, field('Password', pw, join ? 'At least 10 characters. A short sentence works well.' : null), tsBox, btn);
  return h('div', { class: 'wrap' }, h('div', { class: 'formpage' }, h('h1', null, join ? 'Join Darkroom' : 'Welcome back'), h('p', { class: 'lede' }, join ? 'Share your photos with everyone, free to use and always credited to you.' : 'Sign in to upload, like and manage your photos.'), form,
    h('p', { class: 'switch' }, join ? 'Already have an account? ' : 'New here? ', link(join ? '/login' : '/join', null, join ? 'Sign in' : 'Create an account'))));
}

// Client prepares the preview + thumbnail (re-encoding drops all metadata); the server re-checks everything.
async function encode(bmp, edge, type, q) {
  const s = Math.min(1, edge / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, c.width, c.height);
  let b = await new Promise(r => c.toBlob(r, type, q));
  if (!b || b.type !== type) b = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
  return b;
}
function avgColor(bmp) { const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); x.drawImage(bmp, 0, 0, 1, 1); const [r, g, b] = x.getImageData(0, 0, 1, 1).data; return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join(''); }
function uploadPage() {
  if (!S.me) { setTimeout(() => go('/join', true)); return h('div'); }
  const err = errBox(), tsBox = h('div', { class: 'ts' }), ts = turnstile(tsBox), prog = h('div', { class: 'prog', hidden: true }, h('i'));
  let file = null, bmp = null;
  const fileIn = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true });
  const drop = h('label', { class: 'drop', tabindex: 0 }, h('div', { class: 'big' }, 'Drop your photo'), h('div', { class: 'sub', text: `JPEG, PNG or WebP up to 20 MB, at least ${S.config.minLongEdge}px on the long edge. Location data is always removed.` }), h('span', { class: 'btn' }, 'Choose a file'), fileIn);
  drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileIn.click(); } };
  ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => pick(e.dataTransfer.files[0]));
  fileIn.onchange = () => pick(fileIn.files[0]);
  async function pick(f) {
    err.hide(); if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return err.show('Choose a JPEG, PNG or WebP image.');
    if (f.size > 20 * 1024 * 1024) return err.show('That file is over 20 MB.');
    try { bmp = await createImageBitmap(f); } catch { return err.show('That image couldn’t be opened.'); }
    const edge = Math.max(bmp.width, bmp.height);
    if (edge < S.config.minLongEdge) { bmp = null; return err.show(`That image is ${edge}px on its long edge; photos need at least ${S.config.minLongEdge}px.`); }
    file = f; const url = URL.createObjectURL(f); cleanup.push(() => URL.revokeObjectURL(url));
    drop.replaceChildren(h('img', { src: url, alt: 'Selected photo preview' }), h('span', { class: 'sub', text: `${bmp.width} × ${bmp.height} · ${(f.size / 1048576).toFixed(1)} MB · tap to change` }), fileIn);
    if (!title.value) title.value = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 80);
  }
  const title = h('input', { class: 'inp', required: true, maxlength: 80 }), desc = h('textarea', { class: 'inp', maxlength: 600 });
  const cat = h('select', { class: 'inp', required: true }, h('option', { value: '' }, 'Choose…'), S.config.categories.map(c => h('option', { value: c, text: c[0].toUpperCase() + c.slice(1) })));
  const loc = h('input', { class: 'inp', maxlength: 60, placeholder: 'Nairobi, Kenya' }), tags = h('input', { class: 'inp', maxlength: 200, placeholder: 'fog, hills, sunrise' });
  const m = (ph, max) => h('input', { class: 'inp m', placeholder: ph, maxlength: max });
  const cam = h('input', { class: 'inp', maxlength: 40, placeholder: 'Read from file' }), lens = h('input', { class: 'inp', maxlength: 60, placeholder: 'Read from file' });
  const ap = m('f/2.8', 8), sh = m('1/250', 10), iso = m('400', 6), fo = m('35mm', 8);
  const btn = h('button', { class: 'btn amber', style: { width: '100%', height: '48px' } }, 'Publish photo');
  const form = h('form', { onsubmit: async e => {
    e.preventDefault(); err.hide();
    if (!file || !bmp) return err.show('Choose a photo first.');
    btn.disabled = true; btn.textContent = 'Preparing…'; prog.hidden = false;
    try {
      const [display, thumb] = await Promise.all([encode(bmp, 2048, 'image/jpeg', 0.88), encode(bmp, 640, 'image/webp', 0.8)]);
      const fd = new FormData();
      fd.append('original', file); fd.append('display', display, 'display.jpg'); fd.append('thumb', thumb, 'thumb.webp');
      for (const [k, el] of Object.entries({ title, description: desc, category: cat, location: loc, tags, camera: cam, lens, aperture: ap, shutter: sh, iso, focal: fo })) fd.append(k, el.value);
      fd.append('color', avgColor(bmp)); fd.append('turnstile', ts.get());
      btn.textContent = 'Uploading…';
      const r = await upload(fd, p => (prog.firstChild.style.width = Math.round(p * 100) + '%'));
      toast(r.status === 'approved' ? 'Published' : 'Submitted. It goes live once a moderator approves it.');
      go('/p/' + r.id);
    } catch (x) { err.show(x.message); ts.reset(); prog.hidden = true; }
    finally { btn.disabled = false; btn.textContent = 'Publish photo'; }
  } }, err.el, field('Title', title), field('Description', desc, 'Optional. The story behind the shot.'),
    h('div', { class: 'row2' }, field('Category', cat), field('Location', loc)), field('Tags', tags, 'Comma separated, up to 10.'),
    h('div', { class: 'row2' }, field('Camera', cam), field('Lens', lens)), h('div', { class: 'row4' }, field('Aperture', ap), field('Shutter', sh), field('ISO', iso), field('Focal', fo)),
    h('p', { class: 'hint', style: { margin: '0 0 12px', fontSize: '13px', color: 'var(--muted)' } }, 'Blank camera fields are filled from your file’s EXIF data. GPS and serial numbers are stripped before storage.'),
    tsBox, prog, btn,
    h('ul', { class: 'rules' }, h('li', null, 'Only upload photos you took yourself.'), h('li', null, 'By publishing you license it under the ', link('/license', null, 'Darkroom License'), '.'), h('li', null, 'No nudity, violence or hateful content.')));
  return h('div', { class: 'wrap' }, h('div', { class: 'up' }, h('div', null, h('h1', { class: 'page-h' }, 'Submit a photo'), h('p', { class: 'lede' }, S.config.autoApprove ? 'Your photo goes live as soon as it uploads.' : 'A moderator reviews each photo before it goes live.'), drop), h('div', null, form)));
}
function settingsPage() {
  if (!S.me) { setTimeout(() => go('/login', true)); return h('div'); }
  const pe = errBox(), ok = h('div', { class: 'okmsg', hidden: true });
  const n = h('input', { class: 'inp', maxlength: 40, value: S.me.displayName, required: true }), bio = h('textarea', { class: 'inp', maxlength: 280 }); bio.value = S.me.bio || '';
  const prof = h('form', { class: 'panel', onsubmit: async e => { e.preventDefault(); pe.hide(); ok.hidden = true; try { S.me = (await api('/api/me', { method: 'PATCH', body: { displayName: n.value, bio: bio.value } })).user; ok.textContent = 'Profile saved.'; ok.hidden = false; } catch (x) { pe.show(x.message); } } },
    h('h2', null, 'Profile'), pe.el, ok, field('Name', n), field('Bio', bio, 'Up to 280 characters.'), h('button', { class: 'btn ink' }, 'Save profile'));
  const we = errBox(), wok = h('div', { class: 'okmsg', hidden: true }), cur = h('input', { class: 'inp', type: 'password', autocomplete: 'current-password', required: true }), nxt = h('input', { class: 'inp', type: 'password', autocomplete: 'new-password', minlength: 10, required: true });
  const pwf = h('form', { class: 'panel', onsubmit: async e => { e.preventDefault(); we.hide(); wok.hidden = true; try { await api('/api/me/password', { method: 'POST', body: { current: cur.value, next: nxt.value } }); cur.value = nxt.value = ''; wok.textContent = 'Password changed. Other devices were signed out.'; wok.hidden = false; } catch (x) { we.show(x.message); } } },
    h('h2', null, 'Password'), we.el, wok, field('Current password', cur), field('New password', nxt, 'At least 10 characters.'), h('button', { class: 'btn ink' }, 'Change password'));
  const de = errBox(), dpw = h('input', { class: 'inp', type: 'password', autocomplete: 'current-password', required: true }), sure = h('input', { type: 'checkbox', required: true, id: 'del-sure' });
  const delf = h('form', { class: 'panel', onsubmit: async e => { e.preventDefault(); de.hide(); try { await api('/api/me', { method: 'DELETE', body: { password: dpw.value } }); S.me = null; toast('Account deleted'); go('/'); } catch (x) { de.show(x.message); } } },
    h('h2', null, 'Delete account'), h('p', { class: 'lede' }, 'Removes your profile and every photo you uploaded. This can’t be undone.'), de.el, field('Password', dpw),
    h('label', { for: 'del-sure', style: { display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '14px', fontSize: '14px' } }, sure, 'I understand my photos will be deleted.'), h('button', { class: 'btn danger' }, 'Delete my account'));
  return h('div', { class: 'wrap' }, h('div', { class: 'formpage', style: { maxWidth: '620px' } }, h('h1', null, 'Settings'), h('p', { class: 'lede', text: '@' + S.me.username }), prof, pwf, delf));
}
function adminPage() {
  if (S.me?.role !== 'admin') return notFound();
  const list = h('div', null, h('div', { class: 'skel', style: { height: '120px' } }));
  const load = () => api('/api/admin/queue').then(({ items }) => {
    list.replaceChildren(...(items.length ? items.map(p => {
      const row = h('div', { class: 'q' }, h('img', { src: safeImg(p.thumb), alt: p.title }),
        h('div', { style: { minWidth: 0 } }, h('b', { text: p.title }), h('div', { class: 'eyebrow', text: `@${p.user.username} · ${p.category} · ${date(p.createdAt)}` }),
          p.reports ? h('div', { class: 'rs', text: `${p.reports} report(s): ${p.reasons}` }) : null, link('/p/' + p.id, null, 'Open')),
        h('div', { class: 'acts' }, ['approved', 'rejected'].map(s => h('button', { class: 'btn ' + (s === 'approved' ? 'ink' : 'danger'), onclick: async () => { try { await api('/api/admin/photos/' + p.id, { method: 'POST', body: { status: s } }); row.remove(); toast(s === 'approved' ? 'Approved' : 'Rejected'); } catch (e) { toast(e.message); } } }, s === 'approved' ? 'Approve' : 'Reject'))));
      return row;
    }) : [h('div', { class: 'empty' }, h('h3', null, 'Queue is clear'), h('p', null, 'No photos are waiting for review.'))]));
  }).catch(e => list.replaceChildren(h('div', { class: 'err', text: e.message })));
  load();
  return h('div', { class: 'wrap' }, h('div', { class: 'prof' }, h('div', null, h('div', { class: 'eyebrow' }, 'Admin'), h('h1', null, 'Moderation'))), list);
}
function licensePage() {
  return h('div', { class: 'wrap' }, h('div', { class: 'formpage', style: { maxWidth: '680px' } }, h('h1', null, 'License'),
    h('p', { class: 'lede' }, 'Community photos on Darkroom can be downloaded and used for free, for commercial and non-commercial purposes. Credit is not required but is always appreciated.'),
    h('div', { class: 'panel' }, h('h2', null, 'Not allowed'), h('ul', null, h('li', null, 'Selling unaltered copies, including as prints or on physical products.'), h('li', null, 'Compiling photos to run a similar or competing service.'), h('li', null, 'Implying endorsement by people or brands shown in a photo.'))),
    h('div', { class: 'panel' }, h('h2', null, 'Web picks'), h('p', null, 'Photos under “Web picks” come from Unsplash, Pexels and Pixabay and follow their own licenses. Each one links to its source and photographer.'))));
}

/* ---------- Boot ---------- */
(async () => {
  try { const [c, m] = await Promise.all([api('/api/config'), api('/api/me')]); S.config = c; S.me = m.user; } catch { /* render with defaults */ }
  render();
})();
})();
