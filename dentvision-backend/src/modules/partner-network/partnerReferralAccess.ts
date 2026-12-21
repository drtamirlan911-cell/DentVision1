import prisma from '../../lib/prisma.js';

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
  const connectionId = String(input.partnerConnectionId || '').trim();
  const locationId = String(input.partnerWorkLocationId || '').trim();
  const mappingId = String(input.partnerServiceMappingId || '').trim();

  if (!clinicId || !clinicBranchId || Boolean(centerId) === Boolean(labId)) {
    return { ok: false, status: 400, code: 'PARTNER_ASSIGNMENT_INVALID', error: 'Для направления выберите ровно одного партнёра и филиал клиники' };
  }
  if (!connectionId || !locationId || !mappingId) {
    return {
      ok: false,
      status: 409,
      code: 'PARTNER_NETWORK_ASSIGNMENT_REQUIRED',
      error: 'Новое направление партнёру требует активного сотрудничества, рабочей точки и услуги из её опубликованного каталога',
    };
  }

  const [clinicOrganization, partnerOrganization] = await Promise.all([
    prisma.organization.findFirst({
      where: { type: 'CLINIC', originalType: 'Clinic', originalId: clinicId, archivedAt: null },
      select: { id: true },
    }),
    prisma.organization.findFirst({
      where: {
        type: centerId ? 'DIAGNOSTIC_CENTER' : 'LABORATORY',
        originalType: centerId ? 'DiagnosticCenter' : 'Laboratory',
        originalId: centerId || labId,
        archivedAt: null,
      },
      select: { id: true, type: true, originalType: true, originalId: true },
    }),
  ]);
  if (!clinicOrganization) {
    return { ok: false, status: 409, code: 'CLINIC_ORGANIZATION_NOT_LINKED', error: 'Клиника ещё не связана с канонической организацией DentVision' };
  }
  if (!partnerOrganization) {
    return { ok: false, status: 404, code: 'PARTNER_ORGANIZATION_NOT_FOUND', error: 'Организация выбранного партнёра не найдена или отключена' };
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
  const scopeMatches = connection.scopes.some((scope) => {
    const branchMatches = !scope.clinicBranchId || scope.clinicBranchId === clinicBranchId;
    const locationMatches = !scope.partnerWorkLocationId || scope.partnerWorkLocationId === locationId;
    const categoriesMatch = categoryMatches(scope.serviceCategories, [
      String(input.category || ''),
      String(service.category || ''),
      mapping.vertical,
      String(service.name || ''),
    ]);
    return branchMatches && locationMatches && categoriesMatch;
  });
  if (!scopeMatches) {
    return { ok: false, status: 403, code: 'PARTNER_CONNECTION_SCOPE_DENIED', error: 'Выбранный филиал клиники, рабочая точка или услуга не входят в согласованную область сотрудничества' };
  }

  return {
    ok: true,
    partnerConnectionId: connection.id,
    partnerWorkLocationId: location.id,
    partnerServiceMappingId: mapping.id,
    clinicOrganizationId: clinicOrganization.id,
    partnerOrganizationId: partnerOrganization.id,
    serviceVertical: mapping.vertical,
  };
}
