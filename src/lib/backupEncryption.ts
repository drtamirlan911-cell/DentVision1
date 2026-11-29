const FORMAT = 'DentVision.EncryptedBackup';
const VERSION = 1;
const CIPHER = 'AES-256-GCM';
const KDF = 'PBKDF2-SHA-256';
const ITERATIONS = 600_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const AAD = 'dentvision:backup:v1';

export interface EncryptedBackupEnvelope {
  format: typeof FORMAT;
  version: number;
  exportedAt: string;
  encryption: {
    cipher: typeof CIPHER;
    kdf: typeof KDF;
    iterations: number;
    salt: string;
    iv: string;
    additionalData: typeof AAD;
  };
  ciphertext: string;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error('Backup file contains invalid base64 data');
  }
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** Return a copied ArrayBuffer-backed view accepted by the DOM WebCrypto typings. */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function resolveCrypto(cryptoApi?: Crypto): Crypto {
  const resolved = cryptoApi ?? globalThis.crypto;
  if (!resolved?.subtle || typeof resolved.getRandomValues !== 'function') {
    throw new Error('Secure browser cryptography is unavailable');
  }
  return resolved;
}

function validatePassphrase(passphrase: string): void {
  if (typeof passphrase !== 'string' || passphrase.trim().length < 16) {
    throw new Error('Use a backup passphrase of at least 16 characters');
  }
}

async function deriveBackupKey(
  passphrase: string,
  salt: Uint8Array,
  cryptoApi: Crypto,
  usage: KeyUsage[],
): Promise<CryptoKey> {
  const material = await cryptoApi.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return cryptoApi.subtle.deriveKey(
    { name: 'PBKDF2', salt: toArrayBuffer(salt), iterations: ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  );
}

/** Encrypt an exported clinic backup before it is saved to the user's device. */
export async function encryptBackupPayload(
  payload: unknown,
  passphrase: string,
  cryptoApi?: Crypto,
): Promise<EncryptedBackupEnvelope> {
  validatePassphrase(passphrase);
  const crypto = resolveCrypto(cryptoApi);
  const serialized = JSON.stringify(payload);
  if (serialized === undefined) throw new Error('Backup data cannot be serialized');

  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveBackupKey(passphrase, salt, crypto, ['encrypt']);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: new TextEncoder().encode(AAD), tagLength: 128 },
    key,
    new TextEncoder().encode(serialized),
  );

  return {
    format: FORMAT,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    encryption: {
      cipher: CIPHER,
      kdf: KDF,
      iterations: ITERATIONS,
      salt: toBase64(salt),
      iv: toBase64(iv),
      additionalData: AAD,
    },
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  };
}

/** Decrypt a locally held backup file; no password or plaintext is sent to the server. */
export async function decryptBackupPayload<T = unknown>(
  envelope: EncryptedBackupEnvelope,
  passphrase: string,
  cryptoApi?: Crypto,
): Promise<T> {
  validatePassphrase(passphrase);
  const crypto = resolveCrypto(cryptoApi);
  if (
    !envelope
    || envelope.format !== FORMAT
    || envelope.version !== VERSION
    || envelope.encryption?.cipher !== CIPHER
    || envelope.encryption?.kdf !== KDF
    || envelope.encryption?.additionalData !== AAD
    || !Number.isInteger(envelope.encryption.iterations)
    || envelope.encryption.iterations < 100_000
    || envelope.encryption.iterations > 1_000_000
  ) {
    throw new Error('Unsupported or invalid DentVision backup format');
  }

  const salt = fromBase64(envelope.encryption.salt);
  const iv = fromBase64(envelope.encryption.iv);
  const ciphertext = fromBase64(envelope.ciphertext);
  if (salt.length !== SALT_BYTES || iv.length !== IV_BYTES || ciphertext.length < 16) {
    throw new Error('Backup file has invalid cryptographic parameters');
  }

  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  const key = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: envelope.encryption.iterations,
      hash: 'SHA-256',
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: new TextEncoder().encode(AAD), tagLength: 128 },
    key,
    toArrayBuffer(ciphertext),
  );
  return JSON.parse(new TextDecoder().decode(plaintext)) as T;
}
