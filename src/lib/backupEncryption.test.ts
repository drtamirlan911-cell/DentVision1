import { webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptBackupPayload, encryptBackupPayload } from './backupEncryption';

const cryptoApi = webcrypto as unknown as Crypto;

describe('encrypted clinic backup export', () => {
  it('encrypts and decrypts the exported clinic dataset without changing its content', async () => {
    const source = {
      clinicId: 'clinic-1',
      patients: [{ id: 'patient-1', medicalHistory: { allergies: ['latex'] }, phone: '+77000000000' }],
      appointments: [{ id: 'appointment-1', notes: 'private clinical note' }],
    };
    const envelope = await encryptBackupPayload(source, 'a long secure backup passphrase', cryptoApi);

    expect(envelope.format).toBe('DentVision.EncryptedBackup');
    expect(envelope.encryption.cipher).toBe('AES-256-GCM');
    expect(JSON.stringify(envelope)).not.toContain('private clinical note');
    expect(JSON.stringify(envelope)).not.toContain('+77000000000');
    await expect(decryptBackupPayload(envelope, 'a long secure backup passphrase', cryptoApi)).resolves.toEqual(source);
  });

  it('uses a new random salt and IV for each export', async () => {
    const first = await encryptBackupPayload({ clinicId: 'clinic-1' }, 'a long secure backup passphrase', cryptoApi);
    const second = await encryptBackupPayload({ clinicId: 'clinic-1' }, 'a long secure backup passphrase', cryptoApi);
    expect(first.encryption.salt).not.toBe(second.encryption.salt);
    expect(first.encryption.iv).not.toBe(second.encryption.iv);
    expect(first.ciphertext).not.toBe(second.ciphertext);
  });

  it('rejects a wrong passphrase and modified ciphertext', async () => {
    const envelope = await encryptBackupPayload({ patient: 'private' }, 'a long secure backup passphrase', cryptoApi);
    await expect(decryptBackupPayload(envelope, 'a different secure passphrase', cryptoApi)).rejects.toThrow();

    const altered = { ...envelope, ciphertext: envelope.ciphertext.slice(0, -4) + 'AAAA' };
    await expect(decryptBackupPayload(altered, 'a long secure backup passphrase', cryptoApi)).rejects.toThrow();
  });

  it('rejects weak passphrases and unsupported envelope versions', async () => {
    await expect(encryptBackupPayload({ data: true }, 'short', cryptoApi)).rejects.toThrow(/16 characters/);
    const envelope = await encryptBackupPayload({ data: true }, 'a long secure backup passphrase', cryptoApi);
    await expect(decryptBackupPayload({ ...envelope, version: 2 }, 'a long secure backup passphrase', cryptoApi)).rejects.toThrow(/Unsupported or invalid/);
  });
});
