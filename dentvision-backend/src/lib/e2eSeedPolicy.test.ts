import { describe, expect, it } from 'vitest';
import { shouldSeedE2EFixtures } from './e2eSeedPolicy.js';

describe('E2E fixture seed guard', () => {
  it('always blocks synthetic fixture seeds in production, even with the explicit flag', () => {
    expect(shouldSeedE2EFixtures('production', 'true')).toBe(false);
    expect(shouldSeedE2EFixtures('production', 'false')).toBe(false);
  });

  it('allows fixtures only when a non-production runtime explicitly opts in', () => {
    expect(shouldSeedE2EFixtures('development', 'true')).toBe(true);
    expect(shouldSeedE2EFixtures('test', 'true')).toBe(true);
  });

  it('does not seed fixtures by default in development or test', () => {
    expect(shouldSeedE2EFixtures('development', undefined)).toBe(false);
    expect(shouldSeedE2EFixtures('test', 'false')).toBe(false);
    expect(shouldSeedE2EFixtures(undefined, 'true')).toBe(true);
  });
});
