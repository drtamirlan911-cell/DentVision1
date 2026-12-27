/**
 * Resolve a patient account only after a clinic-issued, single-use invitation
 * has written Patient.userId. Contact details and national ID are not
 * authentication factors and must never create access to a medical record.
 */
import prisma from '../../lib/prisma.js';
import { normalizePhone } from '../crm/reminderEligibility.js';

export interface PatientMatch {
  id: string;
  clinicId: string;
  birthDate: Date | null;
  via: 'userId';
}

/** Formatting helper retained for clinic contact workflows; never used to authenticate a portal patient. */
export function phoneNeedle(phone: string | null | undefined): string {
  const digits = normalizePhone(phone);
  return digits.length >= 10 ? digits.slice(-10) : '';
}

export function phonesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = phoneNeedle(a);
  return !!left && left === phoneNeedle(b);
}

/**
 * A portal identity is valid only when a trusted clinic invitation has already
 * linked the exact authenticated account. Email, phone and IIN matching are
 * deliberately excluded because they can be known, mistyped or unverified.
 */
export async function resolvePatientForUser(
  user: { id: string; clinicId?: string | null },
  opts: { clinicId?: string | null } = {},
): Promise<PatientMatch | null> {
  if (!user?.id) return null;
  const effectiveClinicId = opts.clinicId ?? user.clinicId ?? null;
  const patient = await prisma.patient.findFirst({
    where: {
      userId: user.id,
      deletedAt: null,
      ...(effectiveClinicId ? { clinicId: effectiveClinicId } : {}),
    },
    select: { id: true, clinicId: true, birthDate: true },
  });
  return patient ? { ...patient, via: 'userId' } : null;
}
