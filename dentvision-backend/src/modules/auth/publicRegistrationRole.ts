import type { UserRole } from '@prisma/client';

/**
 * Public registration is deliberately unprivileged. Patient is the only
 * customer-facing role that may be requested directly because it grants access
 * only to the patient's own portal after clinic-issued identity linking.
 * Clinic and partner roles must still come from a verified organization role
 * or an explicit invitation.
 */
export function publicRegistrationRole(raw: unknown): UserRole {
  return String(raw || '').trim().toUpperCase() === 'PATIENT' ? 'PATIENT' : 'STUDENT';
}
