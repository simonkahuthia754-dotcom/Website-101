// Tiny S3 client (SigV4 over fetch) for Backblaze B2. Same put/get/delete shape as an R2 binding.
const enc = new TextEncoder(), hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async d => hex(await crypto.subtle.digest('SHA-256', typeof d === 'string' ? enc.encode(d) : d));
const hmac = async (k, d) => crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', k, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), enc.encode(d));
const uri = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());

export async function sign({ method, host, path, query = '', headers = {}, payloadHash, region, keyId, secret, date = new Date() }) {
  const amz = date.toISOString().replace(/[:-]|\.\d{3}/g, ''), day = amz.slice(0, 8);
  const h = { ...headers, host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amz };
  const names = Object.keys(h).map(k => k.toLowerCase()).sort();
  const lower = Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), String(v).trim()]));
  const canon = [method, path, query, names.map(n => `${n}:${lower[n]}\n`).join(''), names.join(';'), payloadHash].join('\n');
  const scope = `${day}/${region}/s3/aws4_request`;
  const sts = ['AWS4-HMAC-SHA256', amz, scope, await sha(canon)].join('\n');
  let k = await hmac(enc.encode('AWS4' + secret), day);
  for (const p of [region, 's3', 'aws4_request']) k = await hmac(k, p);
  const signature = hex(await hmac(k, sts));
  return { ...lower, authorization: `AWS4-HMAC-SHA256 Credential=${keyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` };
}

export function b2(env, f = fetch) {
  const ep = String(env.B2_ENDPOINT || '').replace(/^https:\/\//, '').replace(/\/$/, '');
  if (!/^s3\.[a-z0-9-]+\.backblazeb2\.com$/.test(ep) || !env.B2_BUCKET || !env.B2_KEY_ID || !env.B2_APP_KEY) throw new Error('B2 settings missing or invalid');
  const region = ep.split('.')[1];
  const call = async (method, key, body, extra = {}) => {
    const path = `/${env.B2_BUCKET}/${key.split('/').map(uri).join('/')}`;
    const payloadHash = body ? await sha(body) : await sha('');
    const headers = await sign({ method, host: ep, path, headers: extra, payloadHash, region, keyId: env.B2_KEY_ID, secret: env.B2_APP_KEY });
    delete headers.host;
    return f(`https://${ep}${path}`, { method, headers, body });
  };
  return {
    put: async (k, data, o) => { const r = await call('PUT', k, new Uint8Array(data), { 'content-type': o?.httpMetadata?.contentType || 'application/octet-stream' }); if (!r.ok) throw new Error('B2 put ' + r.status); },
    get: async k => { const r = await call('GET', k); if (r.status === 404) return null; if (!r.ok) throw new Error('B2 get ' + r.status); return { body: r.body, size: +r.headers.get('content-length'), httpEtag: r.headers.get('etag') || '"b2"' }; },
    delete: async ks => { for (const k of [].concat(ks)) { const r = await call('DELETE', k); if (!r.ok && r.status !== 404) throw new Error('B2 delete ' + r.status); } },
  };
}
