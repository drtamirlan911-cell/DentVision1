import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export interface MedicalLabPublicStatusCredential {
  accessToken: string;
  accessTokenHash: string;
}

/** Issue a high-entropy customer credential. Persist only its SHA-256 hash. */
export function createMedicalLabPublicStatusCredential(): MedicalLabPublicStatusCredential {
  const accessToken = randomBytes(32).toString('base64url');
  const accessTokenHash = createHash('sha256').update(accessToken, 'utf8').digest('hex');
  return { accessToken, accessTokenHash };
}

/** Verify a public customer credential without timing-leaking hash comparison. */
export function verifyMedicalLabPublicStatusCredential(accessToken: unknown, expectedHash: unknown): boolean {
  if (typeof accessToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(accessToken)) return false;
  if (typeof expectedHash !== 'string' || !/^[a-f0-9]{64}$/.test(expectedHash)) return false;
  const actual = createHash('sha256').update(accessToken, 'utf8').digest();
  const expected = Buffer.from(expectedHash, 'hex');
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}
