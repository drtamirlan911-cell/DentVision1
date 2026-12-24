export const DESTRUCTIVE_RESET_CONFIRMATION =
  'I_UNDERSTAND_THIS_WIPES_ALL_DENTVISION_DATA' as const;

export type DestructiveResetPolicyInput = {
  nodeEnv: string | undefined;
  confirmation: string | undefined;
  databaseUrl: string | undefined;
};

/**
 * Fail-closed gate for the legacy full-database reset/seed entrypoint.
 *
 * Production is permanently denied. Only development/test processes connected
 * to a local PostgreSQL loopback endpoint may proceed, and both require a
 * separate explicit confirmation. A remote URL is rejected even if NODE_ENV
 * was accidentally changed to development.
 */
export function assertDestructiveResetAllowed({
  nodeEnv,
  confirmation,
  databaseUrl,
}: DestructiveResetPolicyInput): void {
  const environment = String(nodeEnv ?? '').trim().toLowerCase();

  if (environment === 'production') {
    throw new Error(
      'Destructive database reset is permanently disabled in production.',
    );
  }

  if (environment !== 'development' && environment !== 'test') {
    throw new Error(
      'Destructive database reset requires NODE_ENV=development or NODE_ENV=test; all other or unset environments are denied.',
    );
  }

  let target: URL;
  try {
    target = new URL(databaseUrl ?? '');
  } catch {
    throw new Error(
      'Destructive database reset requires a valid local PostgreSQL DATABASE_URL.',
    );
  }

  if (target.protocol !== 'postgres:' && target.protocol !== 'postgresql:') {
    throw new Error(
      'Destructive database reset requires a PostgreSQL DATABASE_URL.',
    );
  }

  const hostname = target.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!['localhost', '127.0.0.1', '::1'].includes(hostname)) {
    throw new Error(
      'Destructive database reset is restricted to localhost, 127.0.0.1 or ::1; remote database hosts are denied.',
    );
  }

  if (confirmation !== DESTRUCTIVE_RESET_CONFIRMATION) {
    throw new Error(
      'Destructive database reset requires DENTVISION_ALLOW_DESTRUCTIVE_DB_RESET=' +
        DESTRUCTIVE_RESET_CONFIRMATION,
    );
  }
}
