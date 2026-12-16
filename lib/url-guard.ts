import dns from 'node:dns/promises';
import net from 'node:net';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
]);

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;

  // 0.0.0.0/8 (unspecified / current network)
  if (a === 0) return true;
  // 10.0.0.0/8 (RFC1918 private)
  if (a === 10) return true;
  // 100.64.0.0/10 (Carrier-Grade NAT)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (link-local & cloud metadata 169.254.169.254)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC1918 private)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24, 192.0.2.0/24 (IETF / TEST-NET)
  if (a === 192 && b === 0) return true;
  // 192.168.0.0/16 (RFC1918 private)
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (benchmarking)
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved
  if (a >= 224) return true;

  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();

  // Loopback (::1), unspecified (::), or IPv4-mapped/compatible forms (::ffff:..., 0:0:0:0:0:ffff:...)
  if (
    normalized === '::1' ||
    normalized === '::' ||
    normalized === '0:0:0:0:0:0:0:1' ||
    normalized === '0:0:0:0:0:0:0:0' ||
    normalized.includes('::ffff:') ||
    normalized.startsWith('0:0:0:0:0:ffff:')
  ) {
    return true;
  }

  // Unique local addresses (fc00::/7 -> fc.. or fd..)
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) {
    return true;
  }

  // Link-local (fe80::/10 -> fe8., fe9., fea., feb.)
  if (/^fe[89ab]/i.test(normalized)) {
    return true;
  }

  // Documentation (2001:db8::/32)
  if (normalized.startsWith('2001:db8:') || normalized.startsWith('2001:0db8:')) {
    return true;
  }

  // Multicast (ff00::/8)
  if (normalized.startsWith('ff')) {
    return true;
  }

  return false;
}

function isBlockedIP(ip: string): boolean {
  const ipVersion = net.isIP(ip);
  if (ipVersion === 4) return isPrivateIPv4(ip);
  if (ipVersion === 6) return isPrivateIPv6(ip);
  return true;
}

export interface ValidatedEndpoint {
  endpointUrl: string;
  hostname: string;
}

/**
 * Validates a user-supplied provider base URL against SSRF rules:
 * - Strictly requires HTTPS
 * - Disallows credentials in URL
 * - Blocks localhost, internal domains, private/loopback/link-local IP ranges
 * - Resolves DNS and verifies all resolved IPs are public
 */
export async function validateAndBuildEndpoint(
  rawBaseUrl: string,
  suffixPath: string
): Promise<ValidatedEndpoint> {
  const trimmed = rawBaseUrl.trim();
  if (!trimmed) {
    throw new Error('Base URL is required for this provider.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      'Invalid Base URL format. Please enter a valid HTTPS URL (e.g. https://api.openai.com/v1).'
    );
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Custom Base URL must use the https:// protocol.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Base URL must not contain embedded credentials.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Local or internal hostnames are not permitted.');
  }

  // Direct IP literal check (strip brackets for IPv6)
  const bareHost =
    hostname.startsWith('[') && hostname.endsWith(']')
      ? hostname.slice(1, -1)
      : hostname;

  if (net.isIP(bareHost)) {
    if (isBlockedIP(bareHost)) {
      throw new Error(
        'Private, loopback, or link-local IP addresses are not permitted.'
      );
    }
  } else {
    let records: { address: string; family: number }[];
    try {
      records = await dns.lookup(hostname, { all: true });
    } catch {
      throw new Error(
        `Could not resolve host "${hostname}". Please verify the Base URL.`
      );
    }

    if (!records.length || records.some((rec) => isBlockedIP(rec.address))) {
      throw new Error(
        'The target host resolves to a restricted network address.'
      );
    }
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  let finalPath = cleanPath;
  if (suffixPath) {
    finalPath = cleanPath.endsWith(suffixPath)
      ? cleanPath
      : `${cleanPath}${suffixPath}`;
  }

  const endpoint = new URL(parsed.origin);
  endpoint.pathname = finalPath || '/';
  endpoint.search = parsed.search;

  return {
    endpointUrl: endpoint.toString(),
    hostname,
  };
}

export async function validateAndBuildChatEndpoint(
  rawBaseUrl: string
): Promise<ValidatedEndpoint> {
  return validateAndBuildEndpoint(rawBaseUrl, '/chat/completions');
}

