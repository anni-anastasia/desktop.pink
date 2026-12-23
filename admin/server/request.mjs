// What the server needs to know about where a request came from.
import net from 'node:net';

// A browser cannot be made to send this header, so it is safe to believe it even without trustProxy.
export const isHttps = (req) => (req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase() === 'https';

// Browsers treat localhost like HTTPS.
export function isSecure(req) {
  const name = (req.headers.host ?? '').toLowerCase().replace(/:\d+$/, '');
  return isHttps(req) || name === '[::1]' || /^127(\.\d{1,3}){3}$/.test(name) || /^([a-z0-9-]+\.)*localhost$/.test(name);
}

// Only the last address was added by the own proxy, the ones before it can be invented.
export function addressOf(req, trustProxy) {
  const forwarded = trustProxy ? (req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim() : '';
  const address = net.isIP(forwarded) ? forwarded : req.socket?.remoteAddress ?? 'unknown';
  return address.replace(/^::ffff:(?=\d+\.)/i, '').replace(/%.*$/, '');
}

// Everybody with IPv6 has at least a /64, so single addresses would be no limit.
export function networkOf(address) {
  if (!net.isIPv6(address)) return address;
  const [head, tail] = address.split('::');
  const parts = head ? head.split(':') : [];
  if (tail !== undefined) {
    const end = tail ? tail.split(':') : [];
    const used = end.length + (tail.includes('.') ? 1 : 0);
    while (parts.length + used < 8) parts.push('0');
    parts.push(...end);
  }
  return `${parts.slice(0, 4).map((p) => Number.parseInt(p, 16).toString(16)).join(':')}::/64`;
}
