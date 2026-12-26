export type PartnerNetworkConnectionSummary = {
  status?: string | null;
  partner?: { id?: string | null } | null;
  clinic?: { id?: string | null } | null;
};

const TERMINAL_CONNECTION_STATUSES = new Set(['REJECTED', 'TERMINATED', 'EXPIRED']);

/**
 * Returns counterparties for which a connection already blocks a new request.
 * Keep this aligned with partnerConnections.routes.ts: terminal relationships
 * may be re-requested, while pending/active/paused relationships may not.
 */
export function getCurrentCounterpartyOrganizationIds(
  connections: readonly PartnerNetworkConnectionSummary[],
  side: 'partner' | 'clinic',
): Set<string> {
  const ids = new Set<string>();

  for (const connection of connections) {
    const status = String(connection.status || '').trim().toUpperCase();
    if (TERMINAL_CONNECTION_STATUSES.has(status)) continue;

    const id = connection[side]?.id;
    if (typeof id === 'string' && id.trim()) ids.add(id);
  }

  return ids;
}
