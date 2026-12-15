import { describe, expect, it } from 'vitest';
import { canReadLegacyAiActionDetails } from './aiActionVisibility.js';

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
