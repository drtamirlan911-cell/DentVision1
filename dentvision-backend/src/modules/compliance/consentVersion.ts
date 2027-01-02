export function assertCurrentConsentVersion(accepted: boolean, suppliedVersion: string | undefined, currentVersion: string): void {
  if (!accepted) return;

  // An affirmative consent must identify the immutable edition the person
  // opened. Do not silently substitute the latest edition at click time.
  if (!suppliedVersion || suppliedVersion !== currentVersion) {
    throw Object.assign(new Error('Consent version is missing or no longer current'), {
      code: 'STALE_CONSENT_VERSION',
    });
  }
}
