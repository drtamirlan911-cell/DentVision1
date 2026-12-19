const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function resolveApiOrigin(configuredUrl: string | undefined, isDevelopment: boolean): string {
  const configured = String(configuredUrl ?? '').trim();

  if (!configured) {
    if (isDevelopment) return 'http://localhost:3001';
    throw new Error('VITE_API_URL is required for deployed builds; refusing to fall back to a production API.');
  }

  let parsed: URL;
  try {
    parsed = new URL(configured);
  } catch {
    throw new Error('VITE_API_URL must be an absolute HTTP(S) URL.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('VITE_API_URL must use HTTPS (HTTP is allowed only for loopback development/test hosts).');
  }
  if (parsed.username || parsed.password) {
    throw new Error('VITE_API_URL must not contain embedded credentials.');
  }
  if (parsed.protocol === 'http:' && !LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error('VITE_API_URL must use HTTPS for non-loopback hosts.');
  }

  return configured.replace(/\/+$/, '');
}
