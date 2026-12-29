import prisma from '../../lib/prisma.js';
import { parseTengeToMinor } from '../../lib/money.js';
import { canExchangeClinicalReferralData } from './partnerReferralVerification.js';

export type PartnerReferralAssignmentInput = {
  clinicId: string;
  clinicBranchId: string;
  centerId?: string | null;
  labId?: string | null;
  partnerConnectionId?: string | null;
  partnerWorkLocationId?: string | null;
  partnerServiceMappingId?: string | null;
  category: string;
  studyType: string;
};

export type PartnerReferralAssignmentResult =
  | {
      ok: true;
      partnerConnectionId: string;
      partnerWorkLocationId: string;
      partnerServiceMappingId: string;
      partnerAgreementId: string | null;
      partnerAgreementVersion: number | null;
      partnerPriceMinorSnapshot: string | null;
      clinicOrganizationId: string;
      partnerOrganizationId: string;
      serviceVertical: string;
    }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409;
      code: string;
      error: string;
    };

function normalize(value: unknown): string {
  return String(value || '').trim().toLocaleLowerCase('ru-RU').replace(/[^\p{L}\p{N}]+/gu, '');
}

function candidateConnectionScopeMatches(
  scopes: Array<{ clinicBranchId: string | null; partnerWorkLocationId: string | null; serviceCategories: string[] }>,
  value: { clinicBranchId: string; locationId: string; serviceCategory: string; category: string; vertical: string; serviceName: string },
): boolean {
  return scopes.some((scope) =>
    (!scope.clinicBranchId || scope.clinicBranchId === value.clinicBranchId)
    && (!scope.partnerWorkLocationId || scope.partnerWorkLocationId === value.locationId)
    && categoryMatches(scope.serviceCategories, [
      value.category,
      value.serviceCategory,
      value.vertical,
      value.serviceName,
    ]),
  );
}

function categoryMatches(scopeCategories: string[], values: string[]): boolean {
  if (scopeCategories.length === 0) return true;
  const allowed = new Set(scopeCategories.map((value) => String(value).trim().toLocaleLowerCase('ru-RU')));
  return allowed.has('*') || values.some((value) => allowed.has(value.trim().toLocaleLowerCase('ru-RU')));
}

/**
 * Validate and resolve the exact commercial relationship for a new clinic referral.
 * Historical referrals with NULL partner links are untouched; every newly
 * assigned referral to a partner must select a verified service location,
 * a published service mapping and an explicit active connection scope.
 */
export async function validatePartnerReferralAssignment(
  input: PartnerReferralAssignmentInput,
): Promise<PartnerReferralAssignmentResult> {
  const clinicId = String(input.clinicId || '').trim();
  const clinicBranchId = String(input.clinicBranchId || '').trim();
  const centerId = String(input.centerId || '').trim();
  const labId = String(input.labId || '').trim();
  let connectionId = String(input.partnerConnectionId || '').trim();
  let locationId = String(input.partnerWorkLocationId || '').trim();
  let mappingId = String(input.partnerServiceMappingId || '').trim();

  if (!clinicId || !clinicBranchId || Boolean(centerId) === Boolean(labId)) {
    return { ok: false, status: 400, code: 'PARTNER_ASSIGNMENT_INVALID', error: 'Для направления выберите ровно одного партнёра и филиал клиники' };
  }
  const explicitAssignmentCount = [connectionId, locationId, mappingId].filter(Boolean).length;
  if (explicitAssignmentCount !== 0 && explicitAssignmentCount !== 3) {
    return {
      ok: false,
      status: 400,
      code: 'PARTNER_ASSIGNMENT_INCOMPLETE',
      error: 'Идентификаторы партнёрской связи, рабочей точки и услуги должны передаваться вместе',
    };
  }

  const [clinicOrganization, partnerOrganization] = await Promise.all([
    prisma.organization.findFirst({
      where: { type: 'CLINIC', originalType: 'Clinic', originalId: clinicId, archivedAt: null },
      select: { id: true, settings: true },
    }),
    prisma.organization.findFirst({
      where: {
        type: centerId ? 'DIAGNOSTIC_CENTER' : 'LABORATORY',
        originalType: centerId ? 'DiagnosticCenter' : 'Laboratory',
        originalId: centerId || labId,
        archivedAt: null,
      },
      select: { id: true, type: true, originalType: true, originalId: true, settings: true },
    }),
  ]);
  if (!clinicOrganization) {
    return { ok: false, status: 409, code: 'CLINIC_ORGANIZATION_NOT_LINKED', error: 'Клиника ещё не связана с канонической организацией DentVision' };
  }
  if (!partnerOrganization) {
    return { ok: false, status: 404, code: 'PARTNER_ORGANIZATION_NOT_FOUND', error: 'Организация выбранного партнёра не найдена или отключена' };
  }
  if (!canExchangeClinicalReferralData(clinicOrganization.settings)) {
    return {
      ok: false,
      status: 409,
      code: 'CLINIC_VERIFICATION_REQUIRED',
      error: 'Передача клинических направлений откроется после завершения проверки клиники. Настройка кабинета и обычная работа с ним доступны отдельно.',
    };
  }
  if (!canExchangeClinicalReferralData(partnerOrganization.settings)) {
    return {
      ok: false,
      status: 409,
      code: 'PARTNER_VERIFICATION_REQUIRED',
      error: 'Партнёр может продолжать настройку кабинета, каталога и коммерческих условий. Передача клинических направлений откроется после завершения проверки организации.',
    };
  }
  const clinicBranch = await prisma.branch.findFirst({
    where: { id: clinicBranchId, organizationId: clinicOrganization.id, active: true },
    select: { id: true },
  });
  if (!clinicBranch) {
    return { ok: false, status: 403, code: 'CLINIC_BRANCH_INVALID', error: 'Выбранный филиал неактивен или не принадлежит клинике' };
  }

  // Compatibility for the existing referral form: it may send only the selected
  // center/laboratory and service name. Auto-resolve only when exactly one
  // approved location + published service + active scope matches.
  if (explicitAssignmentCount === 0) {
    const candidateConnection = await prisma.partnerConnection.findFirst({
      where: {
        clinicOrganizationId: clinicOrganization.id,
        partnerOrganizationId: partnerOrganization.id,
        status: 'ACTIVE',
      },
      include: { scopes: { where: { active: true } } },
    });
    if (!candidateConnection) {
      return { ok: false, status: 409, code: 'PARTNER_CONNECTION_INACTIVE', error: 'Сначала установите и подтвердите сотрудничество с выбранной организацией' };
    }

    const vertical = centerId ? 'DIAGNOSTIC_STUDY' : 'MEDICAL_LAB_TEST';
    const candidates = await prisma.partnerWorkLocationService.findMany({
      where: {
        vertical,
        isActive: true,
        location: {
          organizationId: partnerOrganization.id,
          archivedAt: null,
          publicationStatus: 'VERIFIED',
          OR: [
            { locationType: { not: 'HOSTED_AT_CLINIC' } },
            { locationType: 'HOSTED_AT_CLINIC', hostApprovalStatus: 'APPROVED' },
          ],
        },
      },
      include: {
        location: {
          include: {
            branch: { select: { id: true, active: true, organizationId: true } },
            hostOrganization: { select: { id: true, archivedAt: true } },
            hostBranch: { select: { id: true, active: true, organizationId: true } },
          },
        },
        diagnosticStudy: { select: { id: true, name: true, category: true, active: true, centerId: true, price: true } },
        laboratoryTest: { select: { id: true, name: true, category: true, active: true, labId: true, price: true } },
      },
      take: 500,
    });

    const normalizedCandidates = candidates.filter((candidate) => {
      const source = vertical === 'DIAGNOSTIC_STUDY' ? candidate.diagnosticStudy : candidate.laboratoryTest;
      if (!source || source.active !== true) return false;
      if (vertical === 'DIAGNOSTIC_STUDY' && candidate.diagnosticStudy?.centerId !== centerId) return false;
      if (vertical === 'MEDICAL_LAB_TEST' && candidate.laboratoryTest?.labId !== labId) return false;
      if (normalize(source.name) !== normalize(input.studyType)) return false;
      const location = candidate.location;
      if (location.locationType === 'OWN_BRANCH'
        && (!location.branch?.active || location.branch.organizationId !== partnerOrganization.id)) return false;
      if (location.locationType === 'HOSTED_AT_CLINIC'
        && (!location.hostOrganization || location.hostOrganization.archivedAt
          || location.hostApprovalStatus !== 'APPROVED'
          || (location.hostBranchId && (!location.hostBranch?.active || location.hostBranch.organizationId !== location.hostOrganizationId)))) return false;
      return candidateConnectionScopeMatches(candidateConnection.scopes, {
        clinicBranchId,
        locationId: location.id,
        serviceCategory: String(source.category || ''),
        category: input.category,
        vertical,
        serviceName: source.name,
      });
    });

    if (normalizedCandidates.length === 0) {
      return { ok: false, status: 403, code: 'PARTNER_CONNECTION_SCOPE_DENIED', error: 'Нет опубликованной услуги в согласованной рабочей точке для этого филиала клиники' };
    }
    if (normalizedCandidates.length > 1) {
      return { ok: false, status: 409, code: 'PARTNER_LOCATION_SELECTION_REQUIRED', error: 'У партнёра найдено несколько подходящих рабочих точек. Выберите точку явно в форме направления' };
    }
    connectionId = candidateConnection.id;
    locationId = normalizedCandidates[0].locationId;
    mappingId = normalizedCandidates[0].id;
  }

  const [connection, location, mapping] = await Promise.all([
    prisma.partnerConnection.findUnique({
      where: { id: connectionId },
      include: { scopes: { where: { active: true } } },
    }),
    prisma.partnerWorkLocation.findFirst({
      where: {
        id: locationId,
        organizationId: partnerOrganization.id,
        archivedAt: null,
        publicationStatus: 'VERIFIED',
        OR: [
          { locationType: { not: 'HOSTED_AT_CLINIC' } },
          { locationType: 'HOSTED_AT_CLINIC', hostApprovalStatus: 'APPROVED' },
        ],
      },
      include: {
        branch: { select: { id: true, active: true, organizationId: true } },
        hostOrganization: { select: { id: true, archivedAt: true } },
        hostBranch: { select: { id: true, active: true, organizationId: true } },
      },
    }),
    prisma.partnerWorkLocationService.findFirst({
      where: { id: mappingId, locationId, isActive: true },
      include: {
        diagnosticStudy: { select: { id: true, name: true, category: true, active: true, centerId: true } },
        laboratoryTest: { select: { id: true, name: true, category: true, active: true, labId: true } },
        dentalLabService: { select: { id: true, name: true, category: true, active: true, labId: true } },
      },
    }),
  ]);

  if (!location) {
    return { ok: false, status: 404, code: 'PARTNER_LOCATION_UNAVAILABLE', error: 'Рабочая точка партнёра не опубликована или больше недоступна' };
  }
  if (location.locationType === 'OWN_BRANCH'
    && (!location.branch?.active || location.branch.organizationId !== partnerOrganization.id)) {
    return { ok: false, status: 409, code: 'PARTNER_BRANCH_INACTIVE', error: 'Филиал партнёра неактивен или не принадлежит организации' };
  }
  if (location.locationType === 'HOSTED_AT_CLINIC'
    && (!location.hostOrganization || location.hostOrganization.archivedAt
      || location.hostApprovalStatus !== 'APPROVED'
      || (location.hostBranchId && (!location.hostBranch?.active || location.hostBranch.organizationId !== location.hostOrganizationId)))) {
    return { ok: false, status: 409, code: 'HOST_CONSENT_UNAVAILABLE', error: 'Согласие клиники на размещение отозвано или филиал больше неактивен' };
  }
  if (!mapping) {
    return { ok: false, status: 409, code: 'PARTNER_SERVICE_UNAVAILABLE', error: 'Услуга больше не опубликована в выбранной рабочей точке' };
  }

  const isCenterService = mapping.vertical === 'DIAGNOSTIC_STUDY'
    && mapping.diagnosticStudy?.active === true
    && mapping.diagnosticStudy.centerId === centerId;
  const isMedicalLabService = mapping.vertical === 'MEDICAL_LAB_TEST'
    && mapping.laboratoryTest?.active === true
    && mapping.laboratoryTest.labId === labId;
  const service = isCenterService ? mapping.diagnosticStudy : isMedicalLabService ? mapping.laboratoryTest : null;
  if (!service) {
    return { ok: false, status: 400, code: 'PARTNER_SERVICE_VERTICAL_MISMATCH', error: 'Выбранная услуга не принадлежит указанному партнёру или не подходит для этого типа направления' };
  }
  const requestedName = normalize(input.studyType);
  const publishedName = normalize(service.name);
  if (!requestedName || !publishedName || requestedName !== publishedName) {
    return { ok: false, status: 400, code: 'PARTNER_SERVICE_NAME_MISMATCH', error: 'Тип исследования должен совпадать с выбранной опубликованной услугой' };
  }

  if (!connection || connection.status !== 'ACTIVE'
    || connection.clinicOrganizationId !== clinicOrganization.id
    || connection.partnerOrganizationId !== partnerOrganization.id) {
    return { ok: false, status: 409, code: 'PARTNER_CONNECTION_INACTIVE', error: 'Между клиникой и выбранным партнёром нет активного подтверждённого сотрудничества' };
  }
  const scopeMatches = candidateConnectionScopeMatches(connection.scopes, {
    clinicBranchId,
    locationId,
    category: String(input.category || ''),
    serviceCategory: String(service.category || ''),
    vertical: mapping.vertical,
    serviceName: String(service.name || ''),
  });
  if (!scopeMatches) {
    return { ok: false, status: 403, code: 'PARTNER_CONNECTION_SCOPE_DENIED', error: 'Выбранный филиал клиники, рабочая точка или услуга не входят в согласованную область сотрудничества' };
  }

  const activeAgreement = await prisma.partnerAgreement.findFirst({
    where: { connectionId: connection.id, status: 'ACTIVE' },
    orderBy: { version: 'desc' },
    select: { id: true, version: true, terms: true },
  });
  const agreementTerms = activeAgreement?.terms && typeof activeAgreement.terms === 'object' && !Array.isArray(activeAgreement.terms)
    ? activeAgreement.terms as Record<string, unknown>
    : {};
  const agreementOverrides = agreementTerms.servicePriceOverrides && typeof agreementTerms.servicePriceOverrides === 'object'
    && !Array.isArray(agreementTerms.servicePriceOverrides)
    ? agreementTerms.servicePriceOverrides as Record<string, unknown>
    : {};
  const agreementPriceRaw = agreementOverrides[String(service.id)];
  let partnerPriceMinorSnapshot: string | null = null;
  if (typeof agreementPriceRaw === 'string' && /^[0-9]{1,15}$/.test(agreementPriceRaw)) {
    partnerPriceMinorSnapshot = BigInt(agreementPriceRaw).toString();
  } else if (mapping.priceMinorOverride != null) {
    partnerPriceMinorSnapshot = String(mapping.priceMinorOverride);
  } else {
    try {
      const basePrice = (service as { price?: unknown }).price;
      if (basePrice != null) partnerPriceMinorSnapshot = parseTengeToMinor(String(basePrice)).toString();
    } catch {
      partnerPriceMinorSnapshot = null;
    }
  }

  return {
    ok: true,
    partnerConnectionId: connection.id,
    partnerWorkLocationId: location.id,
    partnerServiceMappingId: mapping.id,
    partnerAgreementId: activeAgreement?.id || null,
    partnerAgreementVersion: activeAgreement?.version || null,
    partnerPriceMinorSnapshot,
    clinicOrganizationId: clinicOrganization.id,
    partnerOrganizationId: partnerOrganization.id,
    serviceVertical: mapping.vertical,
  };
}
