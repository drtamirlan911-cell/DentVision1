import { describe, expect, it } from 'vitest';
import { canReadAiActionAggregate, canReadLegacyAiActionDetails } from './aiActionVisibility.js';

describe('legacy AI action detail visibility', () => {
  it('denies the global platform owner because legacy records may contain PHI', () => {
    expect(canReadLegacyAiActionDetails('PLATFORM_OWNER', null)).toBe(false);
  });

  it('denies users without a verified clinic context', () => {
    expect(canReadLegacyAiActionDetails('DOCTOR', null)).toBe(false);
    expect(canReadLegacyAiActionDetails('DIAGNOSTIC_OWNER', null)).toBe(false);
  });

  it('allows a caller only within an active clinic context', () => {
    expect(canReadLegacyAiActionDetails('OWNER', 'clinic-1')).toBe(true);
    expect(canReadLegacyAiActionDetails('DOCTOR', 'clinic-1')).toBe(true);
  });

  it('preserves the explicit cross-tenant Super Admin exception', () => {
    expect(canReadLegacyAiActionDetails('SUPERADMIN', null)).toBe(true);
  });
});

describe('AI action aggregate visibility', () => {
  it('allows platform owner to read aggregate-only platform counts', () => {
    expect(canReadAiActionAggregate('PLATFORM_OWNER', null)).toBe(true);
  });

  it('denies unscoped non-platform accounts from platform-wide counters', () => {
    expect(canReadAiActionAggregate('DOCTOR', null)).toBe(false);
    expect(canReadAiActionAggregate('DIAGNOSTIC_OWNER', null)).toBe(false);
  });

  it('allows clinic-scoped users and explicit Super Admin', () => {
    expect(canReadAiActionAggregate('DOCTOR', 'clinic-1')).toBe(true);
    expect(canReadAiActionAggregate('SUPERADMIN', null)).toBe(true);
  });
});
