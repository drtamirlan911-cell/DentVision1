import { describe, expect, it } from 'vitest';
import { publicRegistrationRole } from './publicRegistrationRole.js';

describe('publicRegistrationRole', () => {
  it('allows a patient-only public role request', () => {
    expect(publicRegistrationRole('PATIENT')).toBe('PATIENT');
    expect(publicRegistrationRole('patient')).toBe('PATIENT');
  });

  it.each(['OWNER', 'ADMIN', 'DOCTOR', 'LAB', 'SUPERADMIN', 'PLATFORM_OWNER', 'SUPPORT', '', null, undefined])(
    'does not grant privileged or unsupported role requests: %s',
    (role) => {
      expect(publicRegistrationRole(role)).toBe('STUDENT');
    },
  );
});
