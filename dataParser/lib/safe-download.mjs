// Image downloads for the dataParser scripts: only https from the listed sites (redirects included), only real webp/png bytes.

export function checkHost(url, hosts) {
  const u = new URL(url);
  const ok = u.protocol === 'https:' && hosts.some((h) => u.hostname === h || u.hostname.endsWith('.' + h));
  if (!ok) throw new Error(`imagem fora dos sites permitidos: ${u.protocol}//${u.hostname}`);
  return u.href;
}

export function isImage(buf) {
  const webp = buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP';
  const png = buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return webp || png;
}

export async function downloadImage(url, { hosts, headers = {}, fetchImpl = fetch }) {
  const href = checkHost(url, hosts);
  const res = await fetchImpl(href, { headers });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${href}`);
  // fetch follows redirects on its own: the final address must pass too.
  checkHost(res.url || href, hosts);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!isImage(buf)) throw new Error('conteúdo que não é imagem: ' + href);
  return buf;
}
