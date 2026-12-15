export function parseTengeAmountToMinor(raw: string): string | null {
  const normalized = raw.trim().replace(',', '.');
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;

  const [whole, fraction = ''] = normalized.split('.');
  const minor = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
  return minor > 0n ? minor.toString() : null;
}

export function minorToTengeInput(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined || !/^\d+$/.test(String(raw))) return '';
  const minor = BigInt(String(raw));
  return (minor / 100n).toString() + '.' + String(minor % 100n).padStart(2, '0');
}

export function formatMinorTenge(raw: string | number | null | undefined): string {
  const input = minorToTengeInput(raw);
  if (!input) return '—';
  const [whole, fraction] = input.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return grouped + ',' + fraction + ' ₸';
}
