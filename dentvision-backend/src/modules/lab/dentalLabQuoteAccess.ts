import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export function createDentalLabQuoteAccessCredential(): { accessToken: string; accessTokenHash: string } {
  const accessToken = randomBytes(32).toString('base64url');
  const accessTokenHash = createHash('sha256').update(accessToken, 'utf8').digest('hex');
  return { accessToken, accessTokenHash };
}

export function verifyDentalLabQuoteAccessCredential(accessToken: unknown, expectedHash: unknown): boolean {
  if (typeof accessToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(accessToken)) return false;
  if (typeof expectedHash !== 'string' || !/^[a-f0-9]{64}$/.test(expectedHash)) return false;
  const actual = createHash('sha256').update(accessToken, 'utf8').digest();
  const expected = Buffer.from(expectedHash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
