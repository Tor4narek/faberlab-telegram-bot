import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export function isPrivateAddress(input) {
  const value = input.toLowerCase().replace(/^\[|\]$/g, '');
  if (value.includes(':')) return value === '::1' || value === '::' || value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe8') || value.startsWith('fe9') || value.startsWith('fea') || value.startsWith('feb') || value.startsWith('::ffff:');
  const parts = value.split('.').map(Number);
  return parts[0] === 0 || parts[0] === 10 || parts[0] === 127 || parts[0] >= 224 ||
    (parts[0] === 169 && parts[1] === 254) || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
    (parts[0] === 192 && parts[1] === 168) || (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) ||
    (parts[0] === 192 && parts[1] === 0 && parts[2] === 0) || (parts[0] === 198 && (parts[1] === 18 || parts[1] === 19));
}

async function publicAddresses(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) throw new Error('Private hostname blocked');
  const records = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true });
  if (!records.length || records.some(({ address }) => isPrivateAddress(address))) throw new Error('Private address blocked');
  return records;
}

export async function assertPublicUrl(raw) {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) throw new Error('Screenshot URL must be public HTTPS');
  await publicAddresses(url.hostname);
  return url;
}

// Every browser request is fulfilled by this HTTPS client. Its DNS lookup validates
// and pins the IP actually passed to the socket, including after redirects.
export async function safeFetchResource(raw, redirects = 0) {
  const url = await assertPublicUrl(raw);
  if (redirects > 3) throw new Error('Too many redirects');
  const agent = new https.Agent({
    keepAlive: false,
    lookup(hostname, options, callback) {
      publicAddresses(hostname).then((records) => options.all ? callback(null, records) : callback(null, records[0].address, records[0].family), callback);
    },
  });
  return new Promise((resolve, reject) => {
    const request = https.get(url, { agent, timeout: 12000, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FaberLabPreview/1.0)', 'Accept-Encoding': 'identity' } }, (response) => {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        response.resume();
        safeFetchResource(new URL(response.headers.location, url).href, redirects + 1).then(resolve, reject);
        return;
      }
      const chunks = [];
      let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > 5_000_000) { request.destroy(new Error('Resource too large')); return; }
        chunks.push(chunk);
      });
      response.on('end', () => resolve({ status: response.statusCode, contentType: response.headers['content-type'] ?? 'application/octet-stream', body: Buffer.concat(chunks) }));
      response.on('error', reject);
    });
    request.on('timeout', () => request.destroy(new Error('Resource timeout')));
    request.on('error', reject);
  }).finally(() => agent.destroy());
}
