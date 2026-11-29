import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const LEGACY_IV_LENGTH = 16;
const V2_IV_LENGTH = 12;
const TAG_LENGTH = 16;
const KEY_MIN_LENGTH = 32;
const KEY_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const V2_PREFIX = 'v2:';
const V2_WRITE_ACK = 'I_HAVE_DEPLOYED_ALL_V2_READERS';

let cachedRawKey: string | null = null;
let cachedDerivedKey: Buffer | null = null;
const cachedVersionedKeys = new Map<string, Buffer>();

type Keyring = { keys: Map<string, string>; activeKeyId: string };

function parseKeyring(raw: string, variableName: string): Map<string, string> {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('[fieldEncryption] ' + variableName + ' must be valid JSON');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('[fieldEncryption] ' + variableName + ' must be a JSON object of key IDs to secrets');
  }

  const keys = new Map<string, string>();
  for (const [keyId, secret] of Object.entries(value as Record<string, unknown>)) {
    if (!KEY_ID_PATTERN.test(keyId) || typeof secret !== 'string' || secret.length < KEY_MIN_LENGTH) {
      throw new Error('[fieldEncryption] ' + variableName + ' contains an invalid key ID or secret');
    }
    keys.set(keyId, secret);
  }
  if (keys.size === 0) throw new Error('[fieldEncryption] ' + variableName + ' must contain at least one key');
  return keys;
}

function resolveVersionedKeyring(): Keyring {
  const raw = process.env.ENCRYPTION_KEYRING_JSON;
  if (!raw) throw new Error('[fieldEncryption] ENCRYPTION_KEYRING_JSON is required for versioned encryption');
  const keys = parseKeyring(raw, 'ENCRYPTION_KEYRING_JSON');
  const activeKeyId = process.env.ENCRYPTION_ACTIVE_KEY_ID;
  if (!activeKeyId || !keys.has(activeKeyId)) {
    throw new Error('[fieldEncryption] ENCRYPTION_ACTIVE_KEY_ID must name a key in ENCRYPTION_KEYRING_JSON');
  }
  return { keys, activeKeyId };
}

function getLegacyKeyCandidates(): string[] {
  const candidates: string[] = [];
  const configured = process.env.ENCRYPTION_KEY;
  if (configured) {
    if (configured.length < KEY_MIN_LENGTH) {
      throw new Error('[fieldEncryption] ENCRYPTION_KEY must contain at least 32 characters');
    }
    candidates.push(configured);
  }

  const legacyRing = process.env.ENCRYPTION_LEGACY_KEYRING_JSON;
  if (legacyRing) {
    for (const secret of parseKeyring(legacyRing, 'ENCRYPTION_LEGACY_KEYRING_JSON').values()) {
      candidates.push(secret);
    }
  }

  if (candidates.length === 0) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('[fieldEncryption] ENCRYPTION_KEY or ENCRYPTION_LEGACY_KEYRING_JSON is required to read legacy ciphertext');
    }
    candidates.push('dev-only-key-not-for-production');
  }
  return [...new Set(candidates)];
}

function getLegacyKey(secret: string): Buffer {
  if (cachedRawKey !== secret || !cachedDerivedKey) {
    cachedDerivedKey = crypto.scryptSync(secret, 'salt', 32);
    cachedRawKey = secret;
  }
  return cachedDerivedKey;
}

function getVersionedKey(secret: string, keyId: string): Buffer {
  const cacheId = keyId + ':' + crypto.createHash('sha256').update(secret).digest('hex');
  const cached = cachedVersionedKeys.get(cacheId);
  if (cached) return cached;
  const derived = crypto.scryptSync(secret, 'dentvision:field-encryption:v2:' + keyId, 32);
  cachedVersionedKeys.set(cacheId, derived);
  return derived;
}

function versionedWritesEnabled(): boolean {
  if (process.env.ENCRYPTION_V2_WRITE_ENABLED !== 'true') return false;
  if (process.env.ENCRYPTION_V2_READERS_DEPLOYED !== V2_WRITE_ACK) {
    throw new Error('[fieldEncryption] v2 writes require explicit confirmation that all v2 readers are deployed');
  }
  return true;
}

function encryptLegacy(plaintext: string): string {
  const candidates = getLegacyKeyCandidates();
  const active = process.env.ENCRYPTION_KEY
    ? candidates.find((candidate) => candidate === process.env.ENCRYPTION_KEY)!
    : candidates[0];
  const iv = crypto.randomBytes(LEGACY_IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, getLegacyKey(active), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return iv.toString('hex') + ':' + cipher.getAuthTag().toString('hex') + ':' + encrypted.toString('hex');
}

function encryptVersioned(plaintext: string): string {
  const keyring = resolveVersionedKeyring();
  const secret = keyring.keys.get(keyring.activeKeyId)!;
  const iv = crypto.randomBytes(V2_IV_LENGTH);
  const aad = Buffer.from('dentvision:field-encryption:v2:' + keyring.activeKeyId, 'utf8');
  const cipher = crypto.createCipheriv(ALGORITHM, getVersionedKey(secret, keyring.activeKeyId), iv);
  cipher.setAAD(aad);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [
    'v2',
    keyring.activeKeyId,
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    encrypted.toString('base64url'),
  ].join(':');
}

function decryptVersioned(ciphertext: string): string {
  const parts = ciphertext.split(':');
  if (
    parts.length !== 5
    || parts[0] !== 'v2'
    || !KEY_ID_PATTERN.test(parts[1])
    || !/^[A-Za-z0-9_-]+$/.test(parts[2])
    || !/^[A-Za-z0-9_-]+$/.test(parts[3])
    || !/^[A-Za-z0-9_-]*$/.test(parts[4])
  ) {
    throw new Error('[fieldEncryption] versioned ciphertext has an invalid format');
  }

  const [, keyId, ivEncoded, tagEncoded, ciphertextEncoded] = parts;
  const keyring = resolveVersionedKeyring();
  const secret = keyring.keys.get(keyId);
  if (!secret) throw new Error('[fieldEncryption] ciphertext references an unavailable key ID');

  try {
    const iv = Buffer.from(ivEncoded, 'base64url');
    const tag = Buffer.from(tagEncoded, 'base64url');
    if (iv.length !== V2_IV_LENGTH || tag.length !== TAG_LENGTH) throw new Error('invalid nonce or tag length');
    const decipher = crypto.createDecipheriv(ALGORITHM, getVersionedKey(secret, keyId), iv);
    decipher.setAAD(Buffer.from('dentvision:field-encryption:v2:' + keyId, 'utf8'));
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertextEncoded, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    throw new Error('[fieldEncryption] ciphertext authentication failed or the configured key is incorrect');
  }
}

function decryptLegacy(ciphertext: string): string {
  const parts = ciphertext.split(':');
  if (
    parts.length !== 3
    || !/^(?:[a-fA-F0-9]{2})+$/.test(parts[0])
    || !/^(?:[a-fA-F0-9]{2})+$/.test(parts[1])
    || !/^(?:[a-fA-F0-9]{2})*$/.test(parts[2])
  ) {
    throw new Error('[fieldEncryption] legacy ciphertext has an invalid format');
  }

  const iv = Buffer.from(parts[0], 'hex');
  const tag = Buffer.from(parts[1], 'hex');
  if (iv.length !== LEGACY_IV_LENGTH || tag.length !== TAG_LENGTH) {
    throw new Error('[fieldEncryption] legacy ciphertext has an invalid nonce or tag length');
  }

  let lastError: unknown;
  for (const secret of getLegacyKeyCandidates()) {
    try {
      const decipher = crypto.createDecipheriv(ALGORITHM, getLegacyKey(secret), iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([
        decipher.update(parts[2], 'hex'),
        decipher.final(),
      ]).toString('utf8');
    } catch (error) {
      lastError = error;
    }
  }
  void lastError;
  throw new Error('[fieldEncryption] legacy ciphertext authentication failed or no configured legacy key can decrypt it');
}

export function encrypt(plaintext: string): string {
  return versionedWritesEnabled() ? encryptVersioned(plaintext) : encryptLegacy(plaintext);
}

export function decrypt(ciphertext: string): string {
  if (ciphertext.startsWith(V2_PREFIX)) return decryptVersioned(ciphertext);
  return decryptLegacy(ciphertext);
}

/** True only when a v2 ciphertext names the currently active write key. */
export function isEncryptedWithActiveKey(ciphertext: string): boolean {
  if (!ciphertext.startsWith(V2_PREFIX)) return false;
  const keyId = ciphertext.split(':', 3)[1];
  const keyring = resolveVersionedKeyring();
  return Boolean(keyId && keyId === keyring.activeKeyId);
}

/** Decrypt old ciphertext and encrypt it with the active v2 key when rotation is enabled. */
export function reencrypt(ciphertext: string): string {
  if (isEncryptedWithActiveKey(ciphertext)) {
    // Also authenticate existing data before accepting it as current.
    decrypt(ciphertext);
    return ciphertext;
  }
  return encrypt(decrypt(ciphertext));
}
