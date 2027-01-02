/**
 * May this clinic send this patient's images to the model?
 *
 * Two gates, both required, and the second only when there is somebody to ask:
 *
 *  1. **The clinic** turns image analysis on (`Clinic.settings.aiImageAnalysis`).
 *     Off by default — radiographs are medical data leaving the platform, so
 *     it is a decision somebody makes, never something that happens because
 *     nobody looked at a setting.
 *  2. **The patient**, linked to a verified portal account and having accepted
 *     a published, version-current purpose-specific consent. A clinic setting
 *     cannot substitute for the patient's own permission.
 *
 * Fail-closed throughout: anything unknown — no clinic, no patient row, an
 * unreadable settings blob — denies. The cost of a wrong "no" is a doctor
 * doing it by hand; the cost of a wrong "yes" is a patient's radiograph
 * leaving the country without their agreement.
 */

import prisma from '../../../lib/prisma.js';
import { mergeClinicSettings } from '../../clinics/clinicSettings.js';
import { isConsentDocumentPublishable } from '../../compliance/consent.catalog.js';
import { isAdultPatient } from '../../patient-portal/patientAge.js';
import { getConsentCatalogItem, getRequiredConsents } from '../../compliance/compliance.service.js';

export const IMAGE_CONSENT_TYPE = 'ai_image_analysis';

export type ImageConsentDenyReason =
  | 'NO_CLINIC'
  | 'CLINIC_DISABLED'
  | 'NO_PATIENT'
  | 'PATIENT_DECLINED'
  | 'PATIENT_NOT_ASKED'
  | 'PATIENT_AGE_UNVERIFIED_OR_MINOR'
  | 'CONSENT_DOCUMENT_NOT_PUBLISHED';

export type ImageConsentDenied = { allowed: false; reason: ImageConsentDenyReason };

export type ImageConsentResult =
  | { allowed: true; patientRegistered: boolean }
  | ImageConsentDenied;

/**
 * Explicit predicate rather than `if (!result.allowed)`.
 *
 * This package compiles without `strictNullChecks`, and control-flow narrowing
 * of a boolean-discriminated union is unreliable there — callers would end up
 * reaching for `as any` to read `reason`.
 */
export function isImageConsentDenied(result: ImageConsentResult): result is ImageConsentDenied {
  return result.allowed === false;
}

/** Human wording for the UI — a refusal has to say what to do about it. */
export const IMAGE_CONSENT_MESSAGE: Record<ImageConsentDenyReason, string> = {
  NO_CLINIC: 'Не удалось определить клинику',
  CLINIC_DISABLED: 'Клиника не включила анализ снимков ИИ — включается в настройках клиники',
  NO_PATIENT: 'Пациент не найден',
  PATIENT_DECLINED: 'Пациент не дал согласия на анализ снимков ИИ',
  PATIENT_NOT_ASKED: 'Нет подтверждённого согласия пациента. До его получения анализ снимка не запускается',
  PATIENT_AGE_UNVERIFIED_OR_MINOR: 'ИИ-анализ недоступен: возраст пациента не подтверждён или требуется согласие законного представителя',
  CONSENT_DOCUMENT_NOT_PUBLISHED: 'Согласие на анализ снимков ИИ ещё не утверждено. Передача изображения модели заблокирована',
};

export async function checkImageAnalysisConsent(
  clinicId: string | null | undefined,
  patientId: string,
): Promise<ImageConsentResult> {
  if (!clinicId) return { allowed: false, reason: 'NO_CLINIC' };

  const clinic = await prisma.clinic.findUnique({
    where: { id: clinicId },
    select: { settings: true },
  });
  if (!clinic) return { allowed: false, reason: 'NO_CLINIC' };
  if (mergeClinicSettings(clinic.settings).aiImageAnalysis !== true) {
    return { allowed: false, reason: 'CLINIC_DISABLED' };
  }

  // Scoped by clinic as well as id: a patient id from another tenant must not
  // resolve here just because the caller's clinic said yes.
  const patient = await prisma.patient.findFirst({
    where: { id: patientId, clinicId },
    select: { userId: true, birthDate: true },
  });
  if (!patient) return { allowed: false, reason: 'NO_PATIENT' };

  // Clinic enablement is not the patient's consent. A walk-in without a linked
  // identity has no verifiable digital permission, so external AI is denied.
  if (!patient.userId) return { allowed: false, reason: 'PATIENT_NOT_ASKED' };
  if (!isAdultPatient(patient.birthDate)) return { allowed: false, reason: 'PATIENT_AGE_UNVERIFIED_OR_MINOR' };

  // Read the effective catalogue backed by the latest published database
  // template. The static catalogue intentionally remains DRAFT until an
  // operator publishes a reviewed edition; consulting it here would keep
  // image analysis permanently disabled even after lawful publication.
  const consentDocument = await getConsentCatalogItem(IMAGE_CONSENT_TYPE);
  if (!consentDocument || !isConsentDocumentPublishable(consentDocument)) {
    return { allowed: false, reason: 'CONSENT_DOCUMENT_NOT_PUBLISHED' };
  }

  // Reuse the append-only evidence check. A legacy Consent row or matching
  // version string without the exact accepted document hash must never authorise
  // an external AI transfer.
  const currentStatus = await getRequiredConsents(patient.userId, 'patient');
  const currentEvidence = currentStatus.items.find((item) => item.type === IMAGE_CONSENT_TYPE);
  if (currentEvidence?.status === 'accepted') {
    return { allowed: true, patientRegistered: true };
  }

  // Preserve a clear refusal reason only when the subject declined the current
  // revision. An older or evidence-less row is "not asked" for this revision.
  const consent = await prisma.consent.findUnique({
    where: { userId_type: { userId: patient.userId, type: IMAGE_CONSENT_TYPE } },
    select: { accepted: true, version: true },
  });
  if (consent?.accepted === false && consent.version === consentDocument.version) {
    return { allowed: false, reason: 'PATIENT_DECLINED' };
  }
  return { allowed: false, reason: 'PATIENT_NOT_ASKED' };
}
