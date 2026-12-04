import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  decryptPatientConversationText,
  encryptPatientConversationText,
} from './patientConversation.service.js';

const originalEnv = {
  nodeEnv: process.env.NODE_ENV,
  encryptionKey: process.env.ENCRYPTION_KEY,
  keyring: process.env.ENCRYPTION_KEYRING_JSON,
  activeKeyId: process.env.ENCRYPTION_ACTIVE_KEY_ID,
  v2Enabled: process.env.ENCRYPTION_V2_WRITE_ENABLED,
  readerAck: process.env.ENCRYPTION_V2_READERS_DEPLOYED,
};

beforeEach(() => {
  process.env.NODE_ENV = 'test';
  process.env.ENCRYPTION_KEY = 'patient-conversation-test-key-with-at-least-32-characters';
  delete process.env.ENCRYPTION_KEYRING_JSON;
  delete process.env.ENCRYPTION_ACTIVE_KEY_ID;
  delete process.env.ENCRYPTION_V2_WRITE_ENABLED;
  delete process.env.ENCRYPTION_V2_READERS_DEPLOYED;
});

afterEach(() => {
  const restore = (name: string, value: string | undefined) => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  };
  restore('NODE_ENV', originalEnv.nodeEnv);
  restore('ENCRYPTION_KEY', originalEnv.encryptionKey);
  restore('ENCRYPTION_KEYRING_JSON', originalEnv.keyring);
  restore('ENCRYPTION_ACTIVE_KEY_ID', originalEnv.activeKeyId);
  restore('ENCRYPTION_V2_WRITE_ENABLED', originalEnv.v2Enabled);
  restore('ENCRYPTION_V2_READERS_DEPLOYED', originalEnv.readerAck);
});

describe('patient conversation PHI codec', () => {
  it('encrypts new escalation reasons and message bodies before persistence', () => {
    const source = 'Patient reports persistent pain in the upper right molar';
    const encrypted = encryptPatientConversationText(source);
    expect(encrypted).toMatch(/^ENC:/);
    expect(encrypted).not.toContain(source);
    expect(decryptPatientConversationText(encrypted)).toBe(source);
  });

  it('keeps legacy plaintext readable while exposing a strict new-write encoder', () => {
    expect(decryptPatientConversationText('legacy support message')).toBe('legacy support message');
    expect(encryptPatientConversationText('')).toMatch(/^ENC:/);
    expect(decryptPatientConversationText(null)).toBe('');
  });
});
