/**
 * Synthetic users, partners, demo catalogues and demo workspaces may only be
 * created by an explicitly opted-in non-production E2E environment.
 */
export function shouldSeedE2EFixtures(nodeEnv: string | undefined, explicitFlag: string | undefined): boolean {
  const isTestRuntime = nodeEnv === 'development' || nodeEnv === 'test';
  return isTestRuntime && explicitFlag === 'true';
}
