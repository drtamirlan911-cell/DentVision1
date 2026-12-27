import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('privacy and patient-consent release contracts', () => {
  it('does not accept draft AI consents and keeps image processing blocked until published', () => {
    const catalog = read('dentvision-backend/src/modules/compliance/consent.catalog.ts')
    const service = read('dentvision-backend/src/modules/compliance/compliance.service.ts')
    const patientAi = read('dentvision-backend/src/modules/ai-patient/aiPatient.routes.ts')
    const imageConsent = read('dentvision-backend/src/modules/ai/os/imageConsent.ts')
    const imageTests = read('dentvision-backend/src/modules/ai/os/imageConsent.test.ts')
    const assistant = read('src/pages/patient-portal/Assistant.tsx')
    const routes = read('src/index.tsx')

    expect(catalog).toContain("documentStatus: 'DRAFT', purposeCode: 'PATIENT_AI_ASSISTANT'")
    expect(catalog).toContain("documentStatus: 'DRAFT', purposeCode: 'PATIENT_AI_IMAGE_ANALYSIS'")
    expect(service).toContain('accepted && !isConsentDocumentPublishable(catalogItem)')
    expect(service).toContain("code: 'CONSENT_DOCUMENT_NOT_PUBLISHED'")
    expect(patientAi).toContain('await upsertConsent(req.user.id, AI_CONSENT_TYPE, accepted')
    expect(patientAi).toContain('PATIENT_AI_CONSENT_REVOKED')
    expect(patientAi).toContain('resolvePatientForUser(req.user)')
    expect(imageConsent).toContain("if (!patient.userId) return { allowed: false, reason: 'PATIENT_NOT_ASKED' }")
    expect(imageConsent).toContain('!isConsentDocumentPublishable(consentDocument)')
    expect(imageTests).toContain('denies an unregistered patient even when the clinic enabled the feature')
    expect(assistant).toContain("statusQuery.data.consentDocumentStatus !== 'PUBLISHED'")
    expect(assistant).toContain('aiConsentRevocationAvailable')
    expect(assistant).toContain('imageConsentRevocationAvailable')
    expect(assistant).toContain('Отозвать прежнее согласие')
    expect(assistant).toContain('Отозвать прежнее разрешение')
    expect(api).toContain('aiConsentRevocationAvailable: boolean')
    expect(api).toContain('imageConsentRevocationAvailable: boolean')
    expect(assistant).toContain('Отключить ассистента')
    expect(assistant).toContain('Отозвать разрешение')
    expect(routes).toContain('path="patient-ai-consent"')
    expect(routes).toContain('path="ai-image-consent"')
    expect(routes).toContain('path="offer"')
  })

  it('routes automated-processing objections to a high-priority support queue with the three-day legal period', () => {
    const settings = read('src/pages/Settings.tsx')
    const help = read('src/pages/Help.tsx')
    const support = read('dentvision-backend/src/modules/support/support.routes.ts')

    expect(settings).toContain("navigate('/help?request=ai-processing-objection')")
    expect(help).toContain("params.get('request') === 'ai-processing-objection'")
    expect(help).toContain("'/help?request=ai-processing-objection'")
    expect(help).toContain('Возражение по ИИ · 3 рабочих дня')
    expect(support).toContain("sourcePath === '/help?request=ai-processing-objection'")
    expect(support).toContain('SupportTicketPriority.HIGH')
    expect(support).toContain('в течение 3 рабочих дней')
  })

  it('requires a verified adult DOB for AI medical-data processing', () => {
    const age = read('dentvision-backend/src/modules/patient-portal/patientAge.ts')
    const patientLink = read('dentvision-backend/src/modules/patient-portal/patientLink.ts')
    const aiPatient = read('dentvision-backend/src/modules/ai-patient/aiPatient.routes.ts')
    const imageConsent = read('dentvision-backend/src/modules/ai/os/imageConsent.ts')
    const api = read('src/utils/api.ts')
    const ui = read('src/pages/patient-portal/Assistant.tsx')

    expect(age).toContain('export function isAdultPatient')
    expect(patientLink).toContain('select: { id: true, clinicId: true, birthDate: true }')
    expect(aiPatient).toContain('!isAdultPatient(match.birthDate)')
    expect(imageConsent).toContain('!isAdultPatient(patient.birthDate)')
    expect(imageConsent).toContain('PATIENT_AGE_UNVERIFIED_OR_MINOR')
    expect(api).toContain('ageEligible: boolean')
    expect(ui).toContain('возраст пациента не подтверждён как 18+')
  })

  it('does not accept draft clinical medical-data consent', () => {
    const catalog = read('dentvision-backend/src/modules/compliance/consent.catalog.ts')
    const service = read('dentvision-backend/src/modules/compliance/compliance.service.ts')
    const consentTests = read('dentvision-backend/src/modules/compliance/consent.catalog.test.ts')
    expect(catalog).toContain("documentStatus: 'DRAFT', purposeCode: 'PATIENT_CLINICAL_DATA'")
    expect(service).toContain('accepted && !isConsentDocumentPublishable(catalogItem)')
    expect(consentTests).toContain('does not treat a legacy accepted row as proof of the exact published document')
  })

  it('records purpose, locale, version and hash metadata in the existing audit log', () => {
    const catalog = read('dentvision-backend/src/modules/compliance/consent.catalog.ts')
    const routes = read('dentvision-backend/src/modules/compliance/compliance.routes.ts')
    const patientAi = read('dentvision-backend/src/modules/ai-patient/aiPatient.routes.ts')
    expect(catalog).toContain('export function consentAuditDetails')
    expect(catalog).toContain('documentHash: consent.documentHash ?? null')
    expect(routes).toContain('details: consentAuditDetails(catalogItem, accepted)')
    expect(patientAi).toContain('consentAuditDetails(consentDocument, accepted)')
  })

  it('requires a verified adult DOB before patient AI or image analysis', () => {
    const age = read('dentvision-backend/src/modules/patient-portal/patientAge.ts')
    const patientLink = read('dentvision-backend/src/modules/patient-portal/patientLink.ts')
    const aiPatient = read('dentvision-backend/src/modules/ai-patient/aiPatient.routes.ts')
    const imageConsent = read('dentvision-backend/src/modules/ai/os/imageConsent.ts')
    const api = read('src/utils/api.ts')
    const ui = read('src/pages/patient-portal/Assistant.tsx')

    expect(age).toContain('export function isAdultPatient')
    expect(patientLink).toContain('select: { id: true, clinicId: true, birthDate: true }')
    expect(aiPatient).toContain('!isAdultPatient(match.birthDate)')
    expect(imageConsent).toContain('!isAdultPatient(patient.birthDate)')
    expect(imageConsent).toContain('PATIENT_AGE_UNVERIFIED_OR_MINOR')
    expect(api).toContain('ageEligible: boolean')
    expect(ui).toContain('возраст пациента не подтверждён как 18+')
    expect(ui).toContain("statusQuery.data?.ageEligible === true")
  })

})
