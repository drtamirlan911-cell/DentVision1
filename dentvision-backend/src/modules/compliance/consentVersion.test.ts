import { describe, expect, it } from 'vitest';
import { assertCurrentConsentVersion } from './consentVersion.js';

describe('exact legal consent version binding', () => {
  it('accepts only the current immutable version explicitly supplied by the client', () => {
    expect(() => assertCurrentConsentVersion(true, '2.1', '2.1')).not.toThrow();
  });

  it('rejects missing or stale versions instead of silently using the latest edition', () => {
    expect(() => assertCurrentConsentVersion(true, undefined, '2.1')).toThrowError(
      expect.objectContaining({ code: 'STALE_CONSENT_VERSION' }),
    );
    expect(() => assertCurrentConsentVersion(true, '', '2.1')).toThrowError(
      expect.objectContaining({ code: 'STALE_CONSENT_VERSION' }),
    );
    expect(() => assertCurrentConsentVersion(true, '2.0', '2.1')).toThrowError(
      expect.objectContaining({ code: 'STALE_CONSENT_VERSION' }),
    );
  });

  it('allows withdrawal without a version, even after the published edition changes', () => {
    expect(() => assertCurrentConsentVersion(false, undefined, '3.0')).not.toThrow();
    expect(() => assertCurrentConsentVersion(false, '1.0', '3.0')).not.toThrow();
  });
});
