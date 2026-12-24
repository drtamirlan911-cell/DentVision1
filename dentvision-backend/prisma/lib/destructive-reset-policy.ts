export const DESTRUCTIVE_RESET_CONFIRMATION =
  'I_UNDERSTAND_THIS_WIPES_ALL_DENTVISION_DATA' as const;

export type DestructiveResetPolicyInput = {
  nodeEnv: string | undefined;
  confirmation: string | undefined;
};

/**
 * Fail-closed gate for the legacy full-database reset/seed entrypoint.
 *
 * Production is permanently denied. Only local development and automated
 * test environments may proceed, and both require a separate explicit
 * confirmation value so an accidental CLI invocation cannot wipe a database.
 */
export function assertDestructiveResetAllowed({
  nodeEnv,
  confirmation,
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

  if (confirmation !== DESTRUCTIVE_RESET_CONFIRMATION) {
    throw new Error(
      'Destructive database reset requires DENTVISION_ALLOW_DESTRUCTIVE_DB_RESET=' +
        DESTRUCTIVE_RESET_CONFIRMATION,
    );
  }
}
