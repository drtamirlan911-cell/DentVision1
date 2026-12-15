export type SupportActorIdentity = { id?: string | null; role?: unknown } | null | undefined;

export function isSupportStaffRole(role: unknown): boolean {
  return role === 'SUPPORT' || role === 'SUPERADMIN';
}

/**
 * Ticket visibility policy.
 * - SUPERADMIN can read all tickets.
 * - SUPPORT can read unassigned tickets and tickets assigned to their own user.
 * - Requesters can read only tickets linked to their own user ID.
 * A ticket ID, organization ID, or client-supplied role is never authorization.
 */
export function canReadSupportTicket(
  actor: SupportActorIdentity,
  requesterUserId: string | null,
  assigneeUserId: string | null,
): boolean {
  if (actor?.role === 'SUPERADMIN') return true;
  if (actor?.role === 'SUPPORT') {
    return typeof actor.id === 'string' && actor.id.length > 0
      && (assigneeUserId === null || assigneeUserId === actor.id);
  }
  return typeof actor?.id === 'string' && actor.id.length > 0 && requesterUserId === actor.id;
}
