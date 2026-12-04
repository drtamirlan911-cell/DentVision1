export function buildPublicDiagnosticsSearchParams(city: string, query: string): string {
  const params = new URLSearchParams();
  const normalizedCity = city.trim();
  const normalizedQuery = query.trim();
  if (normalizedCity) params.set('city', normalizedCity);
  if (normalizedQuery) params.set('q', normalizedQuery);
  return params.toString();
}

export function hasPublicDiagnosticsSearch(city: string, query: string): boolean {
  return Boolean(city.trim() || query.trim());
}
