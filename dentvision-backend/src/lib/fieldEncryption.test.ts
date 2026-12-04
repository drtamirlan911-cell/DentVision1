import { afterEach, describe, expect, it, vi } from 'vitest';

const TEST_KEY = 'test-encryption-key-that-is-long-enough-123';
const CURRENT_KEY = 'current-versioned-field-key-long-enough-456';
const envNames = [
  'ENCRYPTION_KEY',
  'ENCRYPTION_KEYRING_JSON',
  'ENCRYPTION_ACTIVE_KEY_ID',
  'ENCRYPTION_LEGACY_KEYRING_JSON',
  'ENCRYPTION_V2_WRITE_ENABLED',
  'ENCRYPTION_V2_READERS_DEPLOYED',
  'NODE_ENV',
];
const originalEnv = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));

function setVersionedWriteConfig(keys: Record<string, string>, activeKeyId: string) {
  process.env.ENCRYPTION_KEYRING_JSON = JSON.stringify(keys);
  process.env.ENCRYPTION_ACTIVE_KEY_ID = activeKeyId;
  process.env.ENCRYPTION_V2_WRITE_ENABLED = 'true';
  process.env.ENCRYPTION_V2_READERS_DEPLOYED = 'I_HAVE_DEPLOYED_ALL_V2_READERS';
}

describe('field encryption', () => {
  afterEach(() => {
    vi.resetModules();
    for (const name of envNames) {
      const value = originalEnv[name];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it('round-trips legacy encrypted values without changing the persisted format', async () => {
    process.env.NODE_ENV = 'test';
    process.env.ENCRYPTION_KEY = TEST_KEY;
    delete process.env.ENCRYPTION_V2_WRITE_ENABLED;
    const { encrypt, decrypt } = await import('./fieldEncryption.js');
    const encrypted = encrypt('patient-sensitive-value');
    expect(encrypted).toMatch(/^[0-9a-f]{32}:[0-9a-f]{32}:[0-9a-f]*$/);
    expect(decrypt(encrypted)).toBe('patient-sensitive-value');
  });

  it('decrypts ciphertext produced by the existing scrypt salt and AES-GCM format', async () => {
    process.env.NODE_ENV = 'test';
    process.env.ENCRYPTION_KEY = TEST_KEY;
    const { decrypt } = await import('./fieldEncryption.js');
    const legacyCiphertext = '000102030405060708090a0b0c0d0e0f:3e596e8761df19feca547bad0c2de411:04c65131cdb2eda8442c863071eaf52aa8f873c0';
    expect(decrypt(legacyCiphertext)).toBe('legacy patient value');
  });

  it('can decrypt a legacy ciphertext after the active legacy key changes when the old key is retained', async () => {
    process.env.NODE_ENV = 'test';
    process.env.ENCRYPTION_KEY = 'new-active-legacy-key-that-is-long-789';
    process.env.ENCRYPTION_LEGACY_KEYRING_JSON = JSON.stringify({ historic: TEST_KEY });
    const { decrypt } = await import('./fieldEncryption.js');
    const legacyCiphertext = '000102030405060708090a0b0c0d0e0f:3e596e8761df19feca547bad0c2de411:04c65131cdb2eda8442c863071eaf52aa8f873c0';
    expect(decrypt(legacyCiphertext)).toBe('legacy patient value');
  });

  it('fails closed in production when the legacy encryption key is missing', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.ENCRYPTION_KEY;
    delete process.env.ENCRYPTION_LEGACY_KEYRING_JSON;
    const { encrypt } = await import('./fieldEncryption.js');
    expect(() => encrypt('patient-sensitive-value')).toThrow(/ENCRYPTION_KEY/);
  });

  it('reuses the cached legacy derived key while preserving randomized ciphertext', async () => {
    process.env.NODE_ENV = 'test';
    process.env.ENCRYPTION_KEY = TEST_KEY;
    const { encrypt, decrypt } = await import('./fieldEncryption.js');
    const one = encrypt('same value');
    const two = encrypt('same value');
    expect(one).not.toBe(two);
    expect(decrypt(one)).toBe('same value');
    expect(decrypt(two)).toBe('same value');
  });

  it('writes authenticated versioned ciphertext with the explicitly active key', async () => {
    process.env.NODE_ENV = 'test';
    setVersionedWriteConfig({ current: CURRENT_KEY }, 'current');
    const { encrypt, decrypt, isEncryptedWithActiveKey } = await import('./fieldEncryption.js');
    const ciphertext = encrypt('private clinical details');
    expect(ciphertext).toMatch(/^v2:current:/);
    expect(ciphertext).not.toContain('private clinical details');
    expect(isEncryptedWithActiveKey(ciphertext)).toBe(true);
    expect(decrypt(ciphertext)).toBe('private clinical details');
  });

  it('reads old v2 key IDs during rotation while all key IDs remain in the keyring', async () => {
    process.env.NODE_ENV = 'test';
    setVersionedWriteConfig({ old: TEST_KEY }, 'old');
    const { encrypt, decrypt, isEncryptedWithActiveKey, reencrypt } = await import('./fieldEncryption.js');
    const oldCiphertext = encrypt('medical history');
    expect(oldCiphertext).toMatch(/^v2:old:/);

    setVersionedWriteConfig({ old: TEST_KEY, current: CURRENT_KEY }, 'current');
    expect(decrypt(oldCiphertext)).toBe('medical history');
    expect(isEncryptedWithActiveKey(oldCiphertext)).toBe(false);

    const rotated = reencrypt(oldCiphertext);
    expect(rotated).toMatch(/^v2:current:/);
    expect(isEncryptedWithActiveKey(rotated)).toBe(true);
    expect(decrypt(rotated)).toBe('medical history');
  });

  it('refuses versioned writes until all readers are acknowledged', async () => {
    process.env.NODE_ENV = 'test';
    process.env.ENCRYPTION_KEYRING_JSON = JSON.stringify({ current: CURRENT_KEY });
    process.env.ENCRYPTION_ACTIVE_KEY_ID = 'current';
    process.env.ENCRYPTION_V2_WRITE_ENABLED = 'true';
    process.env.ENCRYPTION_V2_READERS_DEPLOYED = 'not-confirmed';
    const { encrypt } = await import('./fieldEncryption.js');
    expect(() => encrypt('must not be written')).toThrow(/all v2 readers are deployed/);
  });

  it('fails closed for unknown key IDs and modified authentication tags', async () => {
    process.env.NODE_ENV = 'test';
    setVersionedWriteConfig({ current: CURRENT_KEY }, 'current');
    const { encrypt, decrypt } = await import('./fieldEncryption.js');
    const ciphertext = encrypt('secret');
    const unknownKey = ciphertext.replace(/^v2:current:/, 'v2:missing:');
    expect(() => decrypt(unknownKey)).toThrow(/unavailable key ID/);
    const parts = ciphertext.split(':');
    parts[3] = Buffer.from('modified-auth-tag').toString('base64url');
    expect(() => decrypt(parts.join(':'))).toThrow(/authentication failed/);
  });

  it('does not silently use legacy encryption when the active keyring is malformed', async () => {
    process.env.NODE_ENV = 'test';
    process.env.ENCRYPTION_KEY = TEST_KEY;
    process.env.ENCRYPTION_KEYRING_JSON = '{not-json';
    process.env.ENCRYPTION_ACTIVE_KEY_ID = 'current';
    process.env.ENCRYPTION_V2_WRITE_ENABLED = 'true';
    process.env.ENCRYPTION_V2_READERS_DEPLOYED = 'I_HAVE_DEPLOYED_ALL_V2_READERS';
    const { encrypt } = await import('./fieldEncryption.js');
    expect(() => encrypt('must fail closed')).toThrow(/must be valid JSON/);
  });
});
