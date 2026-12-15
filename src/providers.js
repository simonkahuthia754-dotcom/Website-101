// Free image APIs, normalised to one shape. Keys stay server-side (Worker secrets).
// Every URL and string from a provider is re-validated: third-party data is untrusted.
import { safeUrl, hexColor, text } from './lib/validate.js';

const clean = (v, max = 120) => { try { return text(typeof v === 'string' ? v : '', { max: 10000 }).slice(0, max); } catch { return ''; } };
const H = {
  unsplash: { img: ['images.unsplash.com'], page: ['unsplash.com'] },
  pexels: { img: ['images.pexels.com'], page: ['pexels.com'] },
  pixabay: { img: ['pixabay.com', 'cdn.pixabay.com'], page: ['pixabay.com'] },
};
const UTM = 'utm_source=lemi&utm_medium=referral'; // required by Unsplash attribution guidelines

function item(source, o) {
  const h = H[source];
  const r = {
    id: `${source}:${String(o.id).replace(/[^\w-]/g, '').slice(0, 40)}`, source,
    thumb: safeUrl(o.thumb, h.img), display: safeUrl(o.display, h.img), full: safeUrl(o.full, h.img),
    width: Math.max(1, +o.width || 1), height: Math.max(1, +o.height || 1),
    color: hexColor(o.color), alt: clean(o.alt, 200),
    author: clean(o.author, 60) || 'Unknown', authorUrl: safeUrl(o.authorUrl, h.page), sourceUrl: safeUrl(o.sourceUrl, h.page),
  };
  return r.thumb && r.display && r.id.length > source.length + 1 ? r : null;
}

const add = (u, q) => `${u}${u.includes('?') ? '&' : '?'}${q}`;
const unsplash = {
  key: 'UNSPLASH_ACCESS_KEY',
  url: (q, page, per, orient) => q
    ? `https://api.unsplash.com/search/photos?query=${encodeURIComponent(q)}&page=${page}&per_page=${per}&content_filter=high${orient ? '&orientation=' + orient : ''}`
    : `https://api.unsplash.com/photos?page=${page}&per_page=${per}&order_by=popular`,
  headers: env => ({ authorization: `Client-ID ${env.UNSPLASH_ACCESS_KEY}`, 'accept-version': 'v1' }),
  map: d => (Array.isArray(d) ? d : d.results || []).map(p => item('unsplash', {
    id: p.id, thumb: p.urls?.small, display: p.urls?.regular, full: p.urls?.full, width: p.width, height: p.height, color: p.color,
    alt: p.alt_description || p.description, author: p.user?.name,
    authorUrl: p.user?.links?.html && add(p.user.links.html, UTM), sourceUrl: p.links?.html && add(p.links.html, UTM),
  })),
};
const pexels = {
  key: 'PEXELS_API_KEY',
  url: (q, page, per, orient) => q
    ? `https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&page=${page}&per_page=${per}${orient ? '&orientation=' + orient : ''}`
    : `https://api.pexels.com/v1/curated?page=${page}&per_page=${per}`,
  headers: env => ({ authorization: env.PEXELS_API_KEY }),
  map: d => (d.photos || []).map(p => item('pexels', {
    id: p.id, thumb: p.src?.medium, display: p.src?.large2x, full: p.src?.original, width: p.width, height: p.height, color: p.avg_color,
    alt: p.alt, author: p.photographer, authorUrl: p.photographer_url, sourceUrl: p.url,
  })),
};
const pixabay = {
  key: 'PIXABAY_API_KEY',
  url: (q, page, per, orient, env) => `https://pixabay.com/api/?key=${encodeURIComponent(env.PIXABAY_API_KEY)}&image_type=photo&safesearch=true&page=${page}&per_page=${Math.max(3, per)}${q ? '&q=' + encodeURIComponent(q.slice(0, 100)) : '&editors_choice=true'}${orient === 'landscape' ? '&orientation=horizontal' : orient === 'portrait' ? '&orientation=vertical' : ''}`,
  headers: () => ({}),
  map: d => (d.hits || []).map(p => item('pixabay', {
    id: p.id, thumb: String(p.webformatURL || '').replace('_640.', '_340.'), display: String(p.webformatURL || '').replace('_640.', '_960.'), full: p.largeImageURL, width: p.imageWidth, height: p.imageHeight,
    alt: p.tags, author: p.user, authorUrl: p.user && p.user_id ? `https://pixabay.com/users/${encodeURIComponent(p.user)}-${+p.user_id}/` : null, sourceUrl: p.pageURL,
  })),
};
export const PROVIDERS = { unsplash, pexels, pixabay };
export const enabled = env => Object.keys(PROVIDERS).filter(k => env[PROVIDERS[k].key]);

// Cache upstream answers at the edge so free-tier quotas (e.g. Unsplash demo: 50 req/h) go a long way.
async function cachedFetch(ctx, url, headers, ttl) {
  const cache = globalThis.caches?.default;
  const key = new Request(`https://cache.lemi.internal/${await digest(url)}`);
  const hit = cache && await cache.match(key);
  if (hit) return hit.json();
  const r = await fetch(url, { headers: { ...headers, 'user-agent': 'Lemi/1.0' }, cf: { cacheTtl: ttl } });
  if (!r.ok) throw new Error(`upstream ${r.status}`);
  const len = +r.headers.get('content-length') || 0;
  if (len > 2e6) throw new Error('upstream too large');
  const body = await r.text();
  if (body.length > 2e6) throw new Error('upstream too large');
  const data = JSON.parse(body);
  if (cache) ctx?.waitUntil?.(cache.put(key, new Response(body, { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${ttl}` } })));
  return data;
}
const digest = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, '0')).join('');

export async function search(env, ctx, { q = '', page = 1, source = 'all', orientation = '' }) {
  const names = enabled(env).filter(n => source === 'all' || n === source);
  const per = names.length > 1 ? 10 : 24;
  const settled = await Promise.allSettled(names.map(async n => {
    const p = PROVIDERS[n];
    return p.map(await cachedFetch(ctx, p.url(q, page, per, orientation, env), p.headers(env), q ? 3600 : 1800)).filter(Boolean);
  }));
  const lists = settled.map(s => (s.status === 'fulfilled' ? s.value : []));
  const out = [];
  for (let i = 0; lists.some(l => l[i]); i++) for (const l of lists) if (l[i]) out.push(l[i]); // interleave sources
  return { items: out, providers: names, failed: names.filter((_, i) => settled[i].status === 'rejected') };
}

export async function cover(env, ctx) {
  const tries = [['unsplash', 'landscape mountains light'], ['pexels', 'landscape'], ['pixabay', 'landscape']].filter(([n]) => env[PROVIDERS[n].key]);
  for (const [n, q] of tries) {
    try {
      const p = PROVIDERS[n];
      const list = p.map(await cachedFetch(ctx, p.url(q, 1, 15, 'landscape', env), p.headers(env), 1800)).filter(Boolean);
      if (list.length) return list[Math.floor((Date.now() / 18e5) % list.length)]; // rotates every 30 min
    } catch { /* try next provider */ }
  }
  return null;
}

// Unsplash requires hitting its download endpoint when a user downloads a photo.
export async function unsplashDownload(env, rawId) {
  const id = String(rawId).replace(/[^\w-]/g, '').slice(0, 40);
  if (!id || !env.UNSPLASH_ACCESS_KEY) return null;
  const r = await fetch(`https://api.unsplash.com/photos/${id}/download`, { headers: unsplash.headers(env) });
  if (!r.ok) return null;
  const d = await r.json().catch(() => ({}));
  return safeUrl(d.url, ['images.unsplash.com', 'unsplash.com']);
}
