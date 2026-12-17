export function safeSupplierDocumentUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim().length < 12 || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    const hostname = url.hostname.toLowerCase();
    if (
      url.protocol !== 'https:'
      || !hostname
      || url.username
      || url.password
      || url.pathname === '/'
      || hostname === 'localhost'
      || hostname.endsWith('.localhost')
      || hostname.endsWith('.local')
      || hostname.endsWith('.internal')
      || hostname.endsWith('.lan')
      || /^\\d{1,3}(\\.\\d{1,3}){3}$/.test(hostname)
      || /^\\[[0-9a-f:]+\\]$/i.test(hostname)
      || /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)
    ) return null;
    return url.toString();
  } catch {
    return null;
  }
}
