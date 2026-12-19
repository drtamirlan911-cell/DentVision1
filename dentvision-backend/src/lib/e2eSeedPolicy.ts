/**
 * Synthetic users, partners, demo catalogues and demo workspaces may only be
 * created by an explicitly opted-in non-production E2E environment.
 */
export function shouldSeedE2EFixtures(nodeEnv: string | undefined, explicitFlag: string | undefined): boolean {
  return nodeEnv !== 'production' && explicitFlag === 'true';
}
