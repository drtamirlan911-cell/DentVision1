import { describe, expect, it } from 'vitest';
import { parseDiagnosticRegistrationRequest } from './diagnosticRegistrationInput.js';

describe('parseDiagnosticRegistrationRequest', () => {
  it('accepts a bounded diagnostic-center request with a valid phone', () => {
    expect(parseDiagnosticRegistrationRequest({
      type: 'center',
      name: '  Центр диагностики  ',
      city: ' Тараз ',
      phone: '+7 (701) 234-56-78',
      comment: 'Просим связаться для подключения.',
    })).toEqual({
      type: 'center',
      name: 'Центр диагностики',
      city: 'Тараз',
      phone: '+7 (701) 234-56-78',
      comment: 'Просим связаться для подключения.',
    });
  });

  it('accepts a laboratory request using normalized email contact', () => {
    expect(parseDiagnosticRegistrationRequest({
      type: 'laboratory',
      name: 'Medical Lab',
      email: ' owner@example.kz ',
    })).toEqual({
      type: 'laboratory',
      name: 'Medical Lab',
      email: 'owner@example.kz',
    });
  });

  it.each([
    null,
    [],
    {},
    { type: 'unknown', name: 'Partner', phone: '+77012345678' },
    { type: 'center', name: 'x', phone: '+77012345678' },
    { type: 'center', name: 'Partner' },
    { type: 'center', name: 'Partner', phone: '123' },
    { type: 'center', name: 'Partner', email: 'not-an-email' },
    { type: 'center', name: 'Partner', phone: '+77012345678', admin: true },
    { type: 'laboratory', name: 'Partner', comment: 'x'.repeat(2001), email: 'owner@example.kz' },
    { type: 'center', name: 'Partner', city: 'x'.repeat(101), phone: '+77012345678' },
  ])('rejects malformed or unsafe payloads: %s', (payload) => {
    expect(parseDiagnosticRegistrationRequest(payload)).toBeNull();
  });

  it('normalizes type and rejects non-string optional fields', () => {
    expect(parseDiagnosticRegistrationRequest({
      type: ' CENTER ', name: 'Partner', email: 'OWNER@example.kz',
    })).toMatchObject({ type: 'center', email: 'owner@example.kz' });
    expect(parseDiagnosticRegistrationRequest({
      type: 'center', name: 'Partner', phone: 77012345678 as any,
    })).toBeNull();
  });
});
