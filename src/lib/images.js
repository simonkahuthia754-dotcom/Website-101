// Image inspection & metadata scrubbing without native deps.
// Identifies the format by magic bytes (never by filename or client MIME), parses dimensions,
// reads camera settings from EXIF, and strips EXIF/XMP/IPTC/text chunks (GPS, serials, names).
const bad = msg => Object.assign(new Error(msg), { imageError: true });
const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const concat = parts => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

export const MAX_DIM = 12000, MAX_PIXELS = 120e6;

export function inspect(buf, { strip = true } = {}) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b.length < 32) throw bad('File is too small to be an image.');
  let r;
  if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) r = jpeg(b, strip);
  else if (ascii(b, 0, 8) === '\x89PNG\r\n\x1a\n') r = png(b, strip);
  else if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') r = webp(b, strip);
  else throw bad('Only JPEG, PNG and WebP images are accepted.');
  if (!r.width || !r.height) throw bad('Could not read the image size.');
  if (r.width > MAX_DIM || r.height > MAX_DIM || r.width * r.height > MAX_PIXELS) throw bad('Image dimensions are too large.');
  return r;
}

function jpeg(b, strip) {
  const out = [b.subarray(0, 2)];
  let i = 2, w = 0, h = 0, exif = null, sawSos = false;
  while (i < b.length - 1) {
    if (b[i] !== 0xFF) throw bad('Corrupt JPEG.');
    const m = b[i + 1];
    if (m === 0xFF) { i++; continue; }
    if (m === 0xD9) { out.push(b.subarray(i, i + 2)); break; }
    if ((m >= 0xD0 && m <= 0xD7) || m === 0x01) { out.push(b.subarray(i, i + 2)); i += 2; continue; }
    if (i + 4 > b.length) throw bad('Corrupt JPEG.');
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2 || i + 2 + len > b.length) throw bad('Corrupt JPEG.');
    if (m === 0xDA) { sawSos = true; out.push(b.subarray(i)); break; } // scan data to end of file
    if (m >= 0xC0 && m <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(m)) { h = (b[i + 5] << 8) | b[i + 6]; w = (b[i + 7] << 8) | b[i + 8]; }
    if (m === 0xE1 && ascii(b, i + 4, 6) === 'Exif\0\0') exif = b.subarray(i + 10, i + 2 + len);
    const isMeta = (m >= 0xE0 && m <= 0xEF) || m === 0xFE;
    const keep = !isMeta || (m === 0xE0 && ascii(b, i + 4, 5) === 'JFIF\0') || (m === 0xE2 && ascii(b, i + 4, 12) === 'ICC_PROFILE\0') || (m === 0xEE && ascii(b, i + 4, 5) === 'Adobe');
    if (keep || !strip) out.push(b.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  if (!sawSos) throw bad('Corrupt JPEG.');
  const meta = exif ? readExif(exif) : {};
  if (strip && meta.orientation > 1 && meta.orientation <= 8) out.splice(1, 0, orientationApp1(meta.orientation)); // keep rotation, nothing else
  return { mime: 'image/jpeg', ext: 'jpg', width: meta.orientation >= 5 && meta.orientation <= 8 ? h : w, height: meta.orientation >= 5 && meta.orientation <= 8 ? w : h, exif: meta, data: strip ? concat(out) : b };
}

// Minimal big-endian TIFF with a single Orientation tag.
function orientationApp1(o) {
  const t = [0x45, 0x78, 0x69, 0x66, 0, 0, 0x4D, 0x4D, 0, 0x2A, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0];
  return new Uint8Array([0xFF, 0xE1, 0, t.length + 2, ...t]);
}

export function readExif(t) {
  if (t.length < 8) return {};
  const le = t[0] === 0x49 && t[1] === 0x49;
  if (!le && !(t[0] === 0x4D && t[1] === 0x4D)) return {};
  const u16 = o => (le ? t[o] | (t[o + 1] << 8) : (t[o] << 8) | t[o + 1]);
  const u32 = o => (le ? t[o] | (t[o + 1] << 8) | (t[o + 2] << 16) | (t[o + 3] << 24) : (t[o] << 24) | (t[o + 1] << 16) | (t[o + 2] << 8) | t[o + 3]) >>> 0;
  const SZ = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
  const out = {}, seen = new Set();
  const str = (o, n) => String.fromCharCode(...t.subarray(o, o + Math.min(n, 64))).replace(/\0.*$/s, '').replace(/[^\x20-\x7E]/g, '').trim();
  const walk = off => {
    if (off < 8 || off + 2 > t.length || seen.has(off) || seen.size > 4) return;
    seen.add(off);
    const n = u16(off);
    if (n > 512) return;
    for (let k = 0; k < n; k++) {
      const e = off + 2 + k * 12;
      if (e + 12 > t.length) return;
      const tag = u16(e), type = u16(e + 2), cnt = u32(e + 4), sz = (SZ[type] || 0) * cnt;
      if (!sz) continue;
      const vo = sz <= 4 ? e + 8 : u32(e + 8);
      if (vo + Math.min(sz, 8) > t.length) continue;
      const rat = () => { const a = u32(vo), d = u32(vo + 4); return d ? a / d : 0; };
      const num = () => (type === 3 ? u16(vo) : type === 4 ? u32(vo) : type === 5 ? rat() : 0);
      switch (tag) {
        case 0x010F: out.make = str(vo, cnt); break;
        case 0x0110: out.model = str(vo, cnt); break;
        case 0x0112: out.orientation = num(); break;
        case 0x8769: walk(u32(e + 8)); break; // Exif sub-IFD (GPS IFD 0x8825 is deliberately never read)
        case 0x829D: out.fnumber = num(); break;
        case 0x829A: { const a = u32(vo), d = u32(vo + 4); if (a && d) out.exposure = a >= d ? `${+(a / d).toFixed(1)}s` : `1/${Math.round(d / a)}`; break; }
        case 0x8827: out.iso = num(); break;
        case 0x920A: out.focal = num(); break;
        case 0xA434: out.lens = str(vo, cnt); break;
      }
    }
  };
  walk(u32(4));
  return out;
}

// EXIF → our form fields (only used when the uploader left them blank).
export function exifFields(x = {}) {
  const make = x.make || '', model = x.model || '';
  const camera = model.toLowerCase().startsWith(make.toLowerCase().split(' ')[0]) ? model : [make, model].filter(Boolean).join(' ');
  return {
    camera: camera.slice(0, 40), lens: (x.lens || '').slice(0, 60),
    aperture: x.fnumber > 0 && x.fnumber < 100 ? `f/${+x.fnumber.toFixed(1)}` : '',
    shutter: x.exposure || '', iso: x.iso > 0 && x.iso < 1e6 ? String(Math.round(x.iso)) : '',
    focal: x.focal > 0 && x.focal < 5000 ? `${Math.round(x.focal)}mm` : '',
  };
}

const PNG_DROP = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);
function png(b, strip) {
  const out = [b.subarray(0, 8)];
  let i = 8, w = 0, h = 0, end = false;
  const u32 = o => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  while (i + 12 <= b.length) {
    const len = u32(i), type = ascii(b, i + 4, 4), total = 12 + len;
    if (!/^[A-Za-z]{4}$/.test(type) || i + total > b.length) throw bad('Corrupt PNG.');
    if (type === 'IHDR') { w = u32(i + 8); h = u32(i + 12); }
    if (type === 'acTL') throw bad('Animated images are not accepted.');
    if (!strip || !PNG_DROP.has(type)) out.push(b.subarray(i, i + total));
    i += total;
    if (type === 'IEND') { end = true; break; }
  }
  if (!end) throw bad('Corrupt PNG.');
  return { mime: 'image/png', ext: 'png', width: w, height: h, exif: {}, data: strip ? concat(out) : b };
}

function webp(b, strip) {
  const u32le = o => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  const u24le = o => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
  const riff = u32le(4) + 8;
  if (riff > b.length || riff < 20) throw bad('Corrupt WebP.');
  const chunks = [];
  let i = 12, w = 0, h = 0, exif = {};
  while (i + 8 <= riff) {
    const type = ascii(b, i, 4), len = u32le(i + 4), total = 8 + len + (len & 1);
    if (i + 8 + len > riff) throw bad('Corrupt WebP.');
    const d = i + 8;
    if (type === 'VP8X') { if (b[d] & 0x02) throw bad('Animated images are not accepted.'); w = u24le(d + 4) + 1; h = u24le(d + 7) + 1; }
    else if (type === 'VP8 ' && !w) { if (b[d + 3] !== 0x9d || b[d + 4] !== 0x01 || b[d + 5] !== 0x2a) throw bad('Corrupt WebP.'); w = (b[d + 6] | (b[d + 7] << 8)) & 0x3fff; h = (b[d + 8] | (b[d + 9] << 8)) & 0x3fff; }
    else if (type === 'VP8L' && !w) { if (b[d] !== 0x2f) throw bad('Corrupt WebP.'); const v = u32le(d + 1); w = (v & 0x3fff) + 1; h = ((v >> 14) & 0x3fff) + 1; }
    else if (type === 'EXIF') { const s = b.subarray(d, d + len); exif = readExif(ascii(s, 0, 6) === 'Exif\0\0' ? s.subarray(6) : s); }
    if (type === 'ANIM' || type === 'ANMF') throw bad('Animated images are not accepted.');
    if (!strip || (type !== 'EXIF' && type !== 'XMP ')) chunks.push(b.slice(i, Math.min(i + total, riff)));
    i += total;
  }
  if (!strip) return { mime: 'image/webp', ext: 'webp', width: w, height: h, exif, data: b };
  for (const c of chunks) if (ascii(c, 0, 4) === 'VP8X') c[8] &= ~0x0C; // clear EXIF+XMP flags
  const body = concat(chunks), head = new Uint8Array(12);
  head.set(b.subarray(0, 12)); const size = body.length + 4;
  head[4] = size & 255; head[5] = (size >> 8) & 255; head[6] = (size >> 16) & 255; head[7] = (size >>> 24) & 255;
  return { mime: 'image/webp', ext: 'webp', width: w, height: h, exif, data: concat([head, body]) };
}

// Average colour from a tiny thumbnail isn't possible without decoding; the client sends one and we validate it.
