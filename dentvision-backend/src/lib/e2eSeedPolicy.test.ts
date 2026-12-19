import { describe, expect, it } from 'vitest';
import { shouldSeedE2EFixtures } from './e2eSeedPolicy.js';

describe('E2E fixture seed guard', () => {
  it('blocks production, staging, missing and unknown runtimes even with the explicit flag', () => {
    expect(shouldSeedE2EFixtures('production', 'true')).toBe(false);
    expect(shouldSeedE2EFixtures('staging', 'true')).toBe(false);
    expect(shouldSeedE2EFixtures(undefined, 'true')).toBe(false);
    expect(shouldSeedE2EFixtures('unknown', 'true')).toBe(false);
  });

  it('allows fixtures only in development/test with the explicit flag', () => {
    expect(shouldSeedE2EFixtures('development', 'true')).toBe(true);
    expect(shouldSeedE2EFixtures('test', 'true')).toBe(true);
  });

  it('does not seed fixtures without the explicit flag', () => {
    expect(shouldSeedE2EFixtures('development', undefined)).toBe(false);
    expect(shouldSeedE2EFixtures('development', 'false')).toBe(false);
    expect(shouldSeedE2EFixtures('test', 'false')).toBe(false);
  });
});
