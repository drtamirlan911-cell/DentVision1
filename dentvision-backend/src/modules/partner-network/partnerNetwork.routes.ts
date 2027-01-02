import { Router } from 'express';
import prisma from '../../lib/prisma.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePlatformOps } from '../../middleware/platformOps.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';
import { resolveUserPermissionPolicy } from '../../lib/resolvePermissions.js';
import { permissionsSatisfy } from '../../lib/permissions.js';
import { auditFromReq } from '../compliance/audit.service.js';
import { safeErrorKind } from '../../lib/safeError.js';
import { parseTengeToMinor } from '../../lib/money.js';
import { uid } from '../../lib/helpers.js';
import { partnerConnectionsRouter } from './partnerConnections.routes.js';
import {
  canPublishPartnerWorkLocation,
  haversineDistanceKm,
  parsePartnerWorkLocationCreate,
  parsePartnerWorkLocationPatch,
} from './partnerWorkLocation.js';
import {
  parsePartnerLocationServices,
  partnerServiceVerticalForOrganization,
  serviceVerticalAllowedForPartner,
} from './partnerLocationServices.js';

export const partnerNetworkRouter = Router();
partnerNetworkRouter.use(authenticate);
partnerNetworkRouter.use('/connections', partnerConnectionsRouter);

const PARTNER_ORGANIZATION_TYPES = ['DIAGNOSTIC_CENTER', 'LABORATORY'] as const;
const DIRECTORY_TAKE = 400;

type OrganizationAccess = {
  id: string;
  type: string;
  originalType: string | null;
  originalId: string | null;
  name: string;
  logo: string | null;
  settings: unknown;
};

async function authorizeOrganization(
  userId: string,
  organizationId: string,
  permission: 'staff.read' | 'staff.write' | 'settings.manage',
  allowedTypes: readonly string[] = PARTNER_ORGANIZATION_TYPES,
): Promise<{ organization: OrganizationAccess | null; allowed: boolean }> {
  const organization = await prisma.organization.findFirst({
    where: { id: organizationId, archivedAt: null, type: { in: [...allowedTypes] } },
    select: { id: true, type: true, originalType: true, originalId: true, name: true, logo: true, settings: true },
  });
  if (!organization) return { organization: null, allowed: false };

  // A platform role is not a tenant membership. Only the platform review routes
  // below may act without an active organization PersonRole.
  const person = await prisma.person.findFirst({
    where: {
      userId,
      organizationId,
      personRoles: { some: { scopeType: 'organization', scopeId: organizationId } },
    },
    select: { id: true },
  });
  if (!person) return { organization, allowed: false };

  const policy = await resolveUserPermissionPolicy(userId, organizationId);
  const allowed = permissionsSatisfy(new Set(policy.permissions), permission);
  return { organization, allowed };
}

async function authorizeLocationOwner(userId: string, locationId: string, permission: 'staff.read' | 'staff.write') {
  const location = await prisma.partnerWorkLocation.findFirst({
    where: { id: locationId, archivedAt: null },
    include: {
      organization: {
        select: { id: true, type: true, originalType: true, originalId: true, name: true, logo: true, settings: true, archivedAt: true },
      },
    },
  });
  if (!location || location.organization.archivedAt) return { location: null, allowed: false };
  const access = await authorizeOrganization(userId, location.organizationId, permission);
  return { location, allowed: Boolean(access.organization && access.allowed) };
}

function validSearchCoordinate(value: unknown, minimum: number, maximum: number): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= minimum && parsed <= maximum ? parsed : null;
}

function hostOwnerRoleAllowed(roleKeys: string[]): boolean {
  return roleKeys.some((key) => {
    const normalized = String(key || '').trim().toLowerCase().replace(/\./g, '_');
    return ['owner', 'org_owner', 'admin', 'org_admin', 'clinic_owner', 'clinic_admin', 'diagnostic_owner', 'diagnostic_admin'].includes(normalized)
      || /_(owner|admin)$/.test(normalized);
  });
}

async function authorizeHostDecision(userId: string, organizationId: string): Promise<boolean> {
  const access = await authorizeOrganization(userId, organizationId, 'staff.write', ['CLINIC']);
  if (!access.organization || !access.allowed) return false;
  const roles = await prisma.personRole.findMany({
    where: {
      scopeType: 'organization',
      scopeId: organizationId,
      person: { userId, organizationId },
    },
    select: { role: { select: { key: true } } },
  });
  return hostOwnerRoleAllowed(roles.map((row) => String(row.role.key || '')));
}

function toPriceMinor(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  try {
    return parseTengeToMinor(String(value)).toString();
  } catch {
    return null;
  }
}

function sourceServiceProjection(
  vertical: 'DIAGNOSTIC_STUDY' | 'MEDICAL_LAB_TEST' | 'DENTAL_LAB_SERVICE',
  source: any,
  mapping?: any,
) {
  if (!source || source.active === false) return null;
  const sourcePriceMinor = vertical === 'DENTAL_LAB_SERVICE'
    ? toPriceMinor(source.defaultPrice)
    : toPriceMinor(source.price);
  const sourceTurnaround = vertical === 'DIAGNOSTIC_STUDY'
    ? source.durationMin
    : vertical === 'MEDICAL_LAB_TEST'
      ? source.turnaroundHr
      : source.turnaroundDays;
  const sourceUnit = vertical === 'DIAGNOSTIC_STUDY'
    ? 'MINUTES'
    : vertical === 'MEDICAL_LAB_TEST'
      ? 'HOURS'
      : 'DAYS';
  const priceOverride = mapping?.priceMinorOverride == null
    ? null
    : String(mapping.priceMinorOverride);
  return {
    id: mapping?.id || null,
    vertical,
    serviceId: source.id,
    name: source.name,
    category: source.category,
    description: source.description || null,
    material: vertical === 'DENTAL_LAB_SERVICE' ? source.material || null : null,
    basePriceMinor: sourcePriceMinor,
    priceMinor: priceOverride ?? sourcePriceMinor,
    turnaroundValue: mapping?.turnaroundValue ?? sourceTurnaround ?? null,
    turnaroundUnit: mapping?.turnaroundUnit ?? (sourceTurnaround == null ? null : sourceUnit),
    isActive: mapping?.isActive !== false,
  };
}

function publicServiceProjection(mapping: any) {
  const source = mapping.diagnosticStudy || mapping.laboratoryTest || mapping.dentalLabService;
  return sourceServiceProjection(mapping.vertical, source, mapping);
}

async function partnerServiceCatalog(organization: {
  type: string;
  originalType: string | null;
  originalId: string | null;
  settings: unknown;
}) {
  const partnerVertical = partnerServiceVerticalForOrganization(organization);
  if (!partnerVertical || !organization.originalId) {
    return { partnerVertical: null, services: [] as any[] };
  }
  if (partnerVertical === 'DIAGNOSTIC_CENTER') {
    const rows = await prisma.diagnosticStudy.findMany({
      where: { centerId: organization.originalId, active: true },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });
    return {
      partnerVertical,
      services: rows.map((row) => sourceServiceProjection('DIAGNOSTIC_STUDY', row)).filter(Boolean),
    };
  }
  if (partnerVertical === 'MEDICAL_LAB') {
    const rows = await prisma.laboratoryTest.findMany({
      where: { labId: organization.originalId, active: true },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });
    return {
      partnerVertical,
      services: rows.map((row) => sourceServiceProjection('MEDICAL_LAB_TEST', row)).filter(Boolean),
    };
  }
  const rows = await prisma.dentalLabService.findMany({
    where: { labId: organization.originalId, active: true },
    orderBy: [{ category: 'asc' }, { name: 'asc' }],
  });
  return {
    partnerVertical,
    services: rows.map((row) => sourceServiceProjection('DENTAL_LAB_SERVICE', row)).filter(Boolean),
  };
}

function publicLocationProjection(location: any, distanceKm?: number) {
  const isAddressPublic = location.isAddressPublic === true;
  const isContactPublic = location.isContactPublic === true;
  return {
    id: location.id,
    partnerOrganizationId: location.organization.id,
    partnerName: location.organization.name,
    partnerType: location.organization.type,
    partnerLogo: location.organization.logo,
    partnerVertical: partnerServiceVerticalForOrganization(location.organization),
    location: {
      id: location.id,
      name: location.name,
      type: location.locationType,
      city: location.city,
      address: isAddressPublic ? location.address : null,
      latitude: isAddressPublic && location.latitude != null ? Number(location.latitude) : null,
      longitude: isAddressPublic && location.longitude != null ? Number(location.longitude) : null,
      contactPhone: isContactPublic ? location.contactPhone : null,
      serviceCategories: location.serviceCategories,
      serviceModes: location.serviceModes,
      serviceArea: location.serviceArea,
      workingHours: location.workingHours,
      services: (location.services || []).map(publicServiceProjection).filter(Boolean),
      hostedAt: location.locationType === 'HOSTED_AT_CLINIC' && location.hostOrganization
        ? {
            organizationName: location.hostOrganization.name,
            branchName: location.hostBranch?.name || null,
          }
        : null,
    },
    distanceKm: distanceKm === undefined ? null : Math.round(distanceKm * 10) / 10,
  };
}

// A clinic opts in before partner organizations can discover it.
partnerNetworkRouter.get('/clinic-discovery-visibility', async (req: AuthRequest, res) => {
  const organizationId = String(req.query.organizationId || '').trim();
  if (!organizationId) return res.status(400).json({ ok: false, error: 'organizationId обязателен' } satisfies ApiResponse);
  try {
    const access = await authorizeOrganization(req.user!.id, organizationId, 'staff.read', ['CLINIC']);
    if (!access.organization) return res.status(404).json({ ok: false, error: 'Клиника не найдена' } satisfies ApiResponse);
    if (!access.allowed) return res.status(403).json({ ok: false, error: 'Нет права читать настройки клиники' } satisfies ApiResponse);
    const settings = access.organization.settings && typeof access.organization.settings === 'object' && !Array.isArray(access.organization.settings)
      ? access.organization.settings as Record<string, unknown>
      : {};
    return res.json({ ok: true, data: { enabled: settings.partnerDiscoveryVisible === true } } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] clinic discovery visibility read', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить настройки видимости клиники' } satisfies ApiResponse);
  }
});

partnerNetworkRouter.patch('/clinic-discovery-visibility', async (req: AuthRequest, res) => {
  const organizationId = String(req.body?.organizationId || '').trim();
  const enabled = req.body?.enabled;
  if (!organizationId || typeof enabled !== 'boolean') {
    return res.status(400).json({ ok: false, error: 'Укажите organizationId и логическое значение enabled' } satisfies ApiResponse);
  }
  try {
    const access = await authorizeOrganization(req.user!.id, organizationId, 'settings.manage', ['CLINIC']);
    if (!access.organization) return res.status(404).json({ ok: false, error: 'Клиника не найдена' } satisfies ApiResponse);
    if (!access.allowed) return res.status(403).json({ ok: false, error: 'Разрешить поиск клиники могут только пользователи с правом settings.manage' } satisfies ApiResponse);
    const settings = access.organization.settings && typeof access.organization.settings === 'object' && !Array.isArray(access.organization.settings)
      ? access.organization.settings as Record<string, unknown>
      : {};
    await prisma.organization.update({
      where: { id: organizationId },
      data: { settings: { ...settings, partnerDiscoveryVisible: enabled } as any },
    });
    await auditFromReq(req, {
      action: 'partner_network.clinic_discovery_visibility_updated',
      entity: 'organization',
      entityId: organizationId,
      details: { enabled },
    });
    return res.json({ ok: true, data: { enabled } } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] clinic discovery visibility update', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось изменить видимость клиники' } satisfies ApiResponse);
  }
});

// Clinic discovery for partners is opt-in. Only active legacy clinic records
// and their public branch names/cities are returned; addresses and contacts
// remain private until the clinic chooses to share them through an agreement.
partnerNetworkRouter.get('/clinic-directory', async (req: AuthRequest, res) => {
  const city = String(req.query.city || '').trim().slice(0, 100);
  try {
    const organizations = await prisma.organization.findMany({
      where: {
        type: 'CLINIC',
        originalType: 'Clinic',
        originalId: { not: null },
        archivedAt: null,
        settings: { path: ['partnerDiscoveryVisible'], equals: true },
        ...(city ? {
          OR: [
            { branches: { some: { active: true, city: { contains: city, mode: 'insensitive' } } } },
            { address: { contains: city, mode: 'insensitive' } },
          ],
        } : {}),
      },
      select: {
        id: true,
        name: true,
        logo: true,
        originalId: true,
        branches: {
          where: { active: true, ...(city ? { city: { contains: city, mode: 'insensitive' as const } } : {}) },
          select: { id: true, name: true, city: true },
          orderBy: [{ city: 'asc' }, { name: 'asc' }],
        },
      },
      orderBy: { name: 'asc' },
      take: 200,
    });
    const clinicIds = organizations.map((organization) => organization.originalId).filter((id): id is string => Boolean(id));
    const activeClinics = await prisma.clinic.findMany({
      where: { id: { in: clinicIds }, active: true },
      select: { id: true, city: true },
    });
    const activeClinicIds = new Set(activeClinics.map((clinic) => clinic.id));
    const cityByClinicId = new Map(activeClinics.map((clinic) => [clinic.id, clinic.city]));
    const result = organizations
      .filter((organization) => Boolean(organization.originalId && activeClinicIds.has(organization.originalId)))
      .map((organization) => ({
        id: organization.id,
        name: organization.name,
        logo: organization.logo,
        city: (organization.originalId && cityByClinicId.get(organization.originalId)) || organization.branches[0]?.city || null,
        branches: organization.branches.map((branch) => ({ id: branch.id, name: branch.name, city: branch.city })),
      }));
    return res.json({ ok: true, data: result, meta: { count: result.length, limit: 200 } } satisfies ApiResponse & { meta: { count: number; limit: number } });
  } catch (error) {
    console.error('[partner-network] clinic directory', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить каталог клиник' } satisfies ApiResponse);
  }
});

// Public business data only. The directory never includes patients, staff,
// organization settings, legal identifiers, internal notes or private contacts.
partnerNetworkRouter.get('/directory', async (req: AuthRequest, res) => {
  try {
    const city = String(req.query.city || '').trim().slice(0, 100);
    const category = String(req.query.category || '').trim().slice(0, 80);
    const serviceId = String(req.query.serviceId || '').trim().slice(0, 120);
    const serviceName = String(req.query.service || '').trim().slice(0, 120);
    const locationType = String(req.query.locationType || '').trim().toUpperCase();
    const partnerType = String(req.query.partnerType || '').trim().toUpperCase();
    const latitude = validSearchCoordinate(req.query.latitude, -90, 90);
    const longitude = validSearchCoordinate(req.query.longitude, -180, 180);
    const radiusKm = validSearchCoordinate(req.query.radiusKm, 1, 500);
    if ((req.query.latitude !== undefined && latitude === null)
      || (req.query.longitude !== undefined && longitude === null)
      || ((latitude === null) !== (longitude === null))) {
      return res.status(400).json({ ok: false, error: 'Координаты поиска должны содержать корректную широту и долготу' } satisfies ApiResponse);
    }
    if (locationType && !['OWN_BRANCH', 'HOSTED_AT_CLINIC', 'MOBILE_SERVICE', 'DELIVERY_AREA', 'PICKUP_POINT'].includes(locationType)) {
      return res.status(400).json({ ok: false, error: 'Неизвестный тип рабочей точки' } satisfies ApiResponse);
    }
    if (partnerType && !['DIAGNOSTIC_CENTER', 'MEDICAL_LAB', 'DENTAL_LAB', 'LABORATORY'].includes(partnerType)) {
      return res.status(400).json({ ok: false, error: 'Неизвестный тип партнёра' } satisfies ApiResponse);
    }

    const rows = await prisma.partnerWorkLocation.findMany({
      where: {
        archivedAt: null,
        publicationStatus: 'VERIFIED',
        hostApprovalStatus: { in: ['NOT_REQUIRED', 'APPROVED'] },
        ...(city ? { city: { contains: city, mode: 'insensitive' as const } } : {}),
        ...(category ? { serviceCategories: { has: category } } : {}),
        ...(locationType ? { locationType } : {}),
        ...((serviceId || serviceName) ? { AND: [
          ...(serviceId ? [{ services: { some: { isActive: true, OR: [
            { diagnosticStudy: { id: serviceId, active: true } },
            { laboratoryTest: { id: serviceId, active: true } },
            { dentalLabService: { id: serviceId, active: true } },
          ] } } }] : []),
          ...(serviceName ? [{ services: { some: { isActive: true, OR: [
            { diagnosticStudy: { name: { contains: serviceName, mode: 'insensitive' as const }, active: true } },
            { laboratoryTest: { name: { contains: serviceName, mode: 'insensitive' as const }, active: true } },
            { dentalLabService: { name: { contains: serviceName, mode: 'insensitive' as const }, active: true } },
          ] } } }] : []),
        ] } : {}),
        organization: { archivedAt: null, type: { in: [...PARTNER_ORGANIZATION_TYPES] } },
      },
      include: {
        organization: { select: { id: true, name: true, type: true, logo: true, settings: true } },
        hostOrganization: { select: { name: true, archivedAt: true } },
        branch: { select: { id: true, active: true, organizationId: true } },
        hostBranch: { select: { name: true, active: true, organizationId: true } },
        services: {
          where: { isActive: true },
          include: {
            diagnosticStudy: { select: { id: true, name: true, category: true, description: true, price: true, durationMin: true, active: true } },
            laboratoryTest: { select: { id: true, name: true, category: true, description: true, price: true, turnaroundHr: true, active: true } },
            dentalLabService: { select: { id: true, name: true, category: true, description: true, material: true, defaultPrice: true, turnaroundDays: true, active: true } },
          },
        },
      },
      orderBy: [{ city: 'asc' }, { name: 'asc' }],
      take: DIRECTORY_TAKE,
    });

    let results = rows
      .filter((row) => canPublishPartnerWorkLocation(row)
        && (row.locationType !== 'OWN_BRANCH' || Boolean(row.branch?.active && row.branch.organizationId === row.organizationId))
        && (row.locationType !== 'HOSTED_AT_CLINIC' || Boolean(row.hostOrganization && !row.hostOrganization.archivedAt))
        && (!row.hostBranchId || Boolean(row.hostBranch?.active && row.hostBranch.organizationId === row.hostOrganizationId)))
      .map((row) => {
      const distance = latitude !== null && longitude !== null && row.latitude !== null && row.longitude !== null
        ? haversineDistanceKm(
            { latitude, longitude },
            { latitude: Number(row.latitude), longitude: Number(row.longitude) },
          )
        : undefined;
      return { row, distance };
    });

    if (partnerType === 'DIAGNOSTIC_CENTER') results = results.filter(({ row }) => row.organization.type === 'DIAGNOSTIC_CENTER');
    if (partnerType === 'LABORATORY') results = results.filter(({ row }) => row.organization.type === 'LABORATORY');
    if (partnerType === 'MEDICAL_LAB' || partnerType === 'DENTAL_LAB') {
      results = results.filter(({ row }) => {
        if (row.organization.type !== 'LABORATORY') return false;
        const vertical = partnerServiceVerticalForOrganization(row.organization);
        return vertical === partnerType;
      });
    }
    if (radiusKm !== null && latitude !== null && longitude !== null) {
      results = results.filter(({ distance }) => distance !== undefined && distance <= radiusKm);
    }
    if (latitude !== null && longitude !== null) {
      results.sort((a, b) => (a.distance ?? Number.POSITIVE_INFINITY) - (b.distance ?? Number.POSITIVE_INFINITY));
    }

    return res.json({
      ok: true,
      data: results.map(({ row, distance }) => publicLocationProjection(row, distance)),
      meta: { count: results.length, limit: DIRECTORY_TAKE },
    } satisfies ApiResponse & { meta: { count: number; limit: number } });
  } catch (error) {
    console.error('[partner-network] directory', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить каталог партнёров' } satisfies ApiResponse);
  }
});

// Organization members manage only locations owned by their exact active tenant.
// Return the existing vertical catalogue for a single authorized work location.
partnerNetworkRouter.get('/locations/:id/service-candidates', async (req: AuthRequest, res) => {
  try {
    const access = await authorizeLocationOwner(req.user!.id, String(req.params.id), 'staff.read');
    if (!access.location) return res.status(404).json({ ok: false, error: 'Рабочая точка не найдена' } satisfies ApiResponse);
    if (!access.allowed && req.user?.role !== 'SUPERADMIN') {
      return res.status(403).json({ ok: false, error: 'Нет права staff.read в организации партнёра' } satisfies ApiResponse);
    }

    const catalog = await partnerServiceCatalog(access.location.organization);
    if (!catalog.partnerVertical) {
      return res.status(409).json({ ok: false, error: 'Не удалось определить тип партнёрской лаборатории или центра по её основной организации' } satisfies ApiResponse);
    }
    const mappings = await prisma.partnerWorkLocationService.findMany({
      where: { locationId: access.location.id, isActive: true },
      include: {
        diagnosticStudy: { select: { id: true, name: true, category: true, description: true, price: true, durationMin: true, active: true } },
        laboratoryTest: { select: { id: true, name: true, category: true, description: true, price: true, turnaroundHr: true, active: true } },
        dentalLabService: { select: { id: true, name: true, category: true, description: true, material: true, defaultPrice: true, turnaroundDays: true, active: true } },
      },
    });
    const byService = new Map<string, typeof mappings[number]>(
      mappings.map((mapping) => [mapping.vertical + ':' + (
        mapping.diagnosticStudyId || mapping.laboratoryTestId || mapping.dentalLabServiceId
      ), mapping] as const),
    );
    const services = catalog.services.map((service: any) => {
      const mapping = byService.get(service.vertical + ':' + service.serviceId);
      return {
        ...service,
        assigned: Boolean(mapping),
        mappingId: mapping?.id || null,
        priceMinorOverride: mapping?.priceMinorOverride == null ? null : String(mapping.priceMinorOverride),
        locationTurnaroundValue: mapping?.turnaroundValue ?? null,
        locationTurnaroundUnit: mapping?.turnaroundUnit ?? null,
      };
    });
    return res.json({
      ok: true,
      data: {
        location: { id: access.location.id, name: access.location.name, locationType: access.location.locationType },
        partnerVertical: catalog.partnerVertical,
        services,
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] service candidates', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить каталог услуг рабочей точки' } satisfies ApiResponse);
  }
});

// Replace a location's active availability set without deleting history.
// Service identity is verified against the exact legacy entity linked to this Organization.
partnerNetworkRouter.put('/locations/:id/services', async (req: AuthRequest, res) => {
  const parsed = parsePartnerLocationServices(req.body?.services);
  if (parsed.ok === false) return res.status(400).json({ ok: false, error: parsed.error } satisfies ApiResponse);
  try {
    const access = await authorizeLocationOwner(req.user!.id, String(req.params.id), 'staff.write');
    if (!access.location) return res.status(404).json({ ok: false, error: 'Рабочая точка не найдена' } satisfies ApiResponse);
    if (!access.allowed) return res.status(403).json({ ok: false, error: 'Нет права staff.write в организации партнёра' } satisfies ApiResponse);

    const location = access.location;
    const catalog = await partnerServiceCatalog(location.organization);
    if (!catalog.partnerVertical || !location.organization.originalId) {
      return res.status(409).json({ ok: false, error: 'У организации не настроен поддерживаемый каталог услуг' } satisfies ApiResponse);
    }

    const grouped = {
      diagnosticStudyIds: parsed.services.filter((item) => item.vertical === 'DIAGNOSTIC_STUDY').map((item) => item.serviceId),
      laboratoryTestIds: parsed.services.filter((item) => item.vertical === 'MEDICAL_LAB_TEST').map((item) => item.serviceId),
      dentalLabServiceIds: parsed.services.filter((item) => item.vertical === 'DENTAL_LAB_SERVICE').map((item) => item.serviceId),
    };
    if (parsed.services.some((item) => !serviceVerticalAllowedForPartner(catalog.partnerVertical!, item.vertical))) {
      return res.status(400).json({ ok: false, error: 'Тип услуги не соответствует вертикали этой организации' } satisfies ApiResponse);
    }

    const [studies, tests, dentalServices] = await Promise.all([
      grouped.diagnosticStudyIds.length
        ? prisma.diagnosticStudy.findMany({
            where: { id: { in: grouped.diagnosticStudyIds }, centerId: location.organization.originalId, active: true },
            select: { id: true },
          })
        : Promise.resolve([]),
      grouped.laboratoryTestIds.length
        ? prisma.laboratoryTest.findMany({
            where: { id: { in: grouped.laboratoryTestIds }, labId: location.organization.originalId, active: true },
            select: { id: true },
          })
        : Promise.resolve([]),
      grouped.dentalLabServiceIds.length
        ? prisma.dentalLabService.findMany({
            where: { id: { in: grouped.dentalLabServiceIds }, labId: location.organization.originalId, active: true },
            select: { id: true },
          })
        : Promise.resolve([]),
    ]);
    if (studies.length !== grouped.diagnosticStudyIds.length
      || tests.length !== grouped.laboratoryTestIds.length
      || dentalServices.length !== grouped.dentalLabServiceIds.length) {
      return res.status(400).json({ ok: false, error: 'Одна или несколько услуг не принадлежат этой организации либо неактивны' } satisfies ApiResponse);
    }

    const saved = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        'partner-location-services:' + location.id,
      );
      await tx.partnerWorkLocationService.updateMany({
        where: { locationId: location.id, isActive: true },
        data: { isActive: false },
      });
      if (parsed.services.length) {
        await tx.partnerWorkLocationService.createMany({
          data: parsed.services.map((item) => ({
            id: uid(),
            locationId: location.id,
            vertical: item.vertical,
            diagnosticStudyId: item.vertical === 'DIAGNOSTIC_STUDY' ? item.serviceId : null,
            laboratoryTestId: item.vertical === 'MEDICAL_LAB_TEST' ? item.serviceId : null,
            dentalLabServiceId: item.vertical === 'DENTAL_LAB_SERVICE' ? item.serviceId : null,
            priceMinorOverride: item.priceMinorOverride === null ? null : BigInt(item.priceMinorOverride),
            turnaroundValue: item.turnaroundValue,
            turnaroundUnit: item.turnaroundUnit,
            isActive: true,
            createdByUserId: req.user!.id,
          })),
        });
      }
      return tx.partnerWorkLocationService.findMany({
        where: { locationId: location.id, isActive: true },
        include: {
          diagnosticStudy: { select: { id: true, name: true, category: true, description: true, price: true, durationMin: true, active: true } },
          laboratoryTest: { select: { id: true, name: true, category: true, description: true, price: true, turnaroundHr: true, active: true } },
          dentalLabService: { select: { id: true, name: true, category: true, description: true, material: true, defaultPrice: true, turnaroundDays: true, active: true } },
        },
      });
    });

    await auditFromReq(req, {
      action: 'partner_work_location.services_updated',
      entity: 'partner_work_location',
      entityId: location.id,
      details: { organizationId: location.organizationId, serviceCount: saved.length },
    });
    return res.json({ ok: true, data: saved.map(publicServiceProjection).filter(Boolean) } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] service availability update', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось сохранить услуги рабочей точки' } satisfies ApiResponse);
  }
});

partnerNetworkRouter.get('/locations', async (req: AuthRequest, res) => {
  const organizationId = String(req.query.organizationId || '').trim();
  if (!organizationId) return res.status(400).json({ ok: false, error: 'organizationId обязателен' } satisfies ApiResponse);
  try {
    const access = await authorizeOrganization(req.user!.id, organizationId, 'staff.read');
    if (!access.organization) return res.status(404).json({ ok: false, error: 'Организация-партнёр не найдена' } satisfies ApiResponse);
    if (!access.allowed && req.user?.role !== 'SUPERADMIN') {
      return res.status(403).json({ ok: false, error: 'Нет права staff.read в этой организации' } satisfies ApiResponse);
    }
    const rows = await prisma.partnerWorkLocation.findMany({
      where: { organizationId, archivedAt: null },
      include: {
        branch: { select: { id: true, name: true, city: true, address: true, active: true } },
        hostOrganization: { select: { id: true, name: true } },
        hostBranch: { select: { id: true, name: true, city: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
    });
    return res.json({ ok: true, data: rows } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] locations list', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить рабочие точки' } satisfies ApiResponse);
  }
});

partnerNetworkRouter.post('/locations', async (req: AuthRequest, res) => {
  const parsed = parsePartnerWorkLocationCreate(req.body);
  if (parsed.ok === false) return res.status(400).json({ ok: false, error: parsed.error } satisfies ApiResponse);
  const organizationId = String(req.body?.organizationId || '').trim();
  if (!organizationId) return res.status(400).json({ ok: false, error: 'organizationId обязателен' } satisfies ApiResponse);
  try {
    const access = await authorizeOrganization(req.user!.id, organizationId, 'staff.write');
    if (!access.organization) return res.status(404).json({ ok: false, error: 'Организация-партнёр не найдена' } satisfies ApiResponse);
    if (!access.allowed) return res.status(403).json({ ok: false, error: 'Нет права staff.write в этой организации' } satisfies ApiResponse);

    const input = parsed.data;
    if (input.locationType === 'OWN_BRANCH') {
      const branch = await prisma.branch.findFirst({
        where: { id: String(input.branchId), organizationId, active: true },
        select: { id: true },
      });
      if (!branch) return res.status(400).json({ ok: false, error: 'Выберите действующий филиал этой организации' } satisfies ApiResponse);
      const linked = await prisma.partnerWorkLocation.findFirst({ where: { branchId: branch.id, archivedAt: null }, select: { id: true } });
      if (linked) return res.status(409).json({ ok: false, error: 'Для этого филиала уже создана рабочая точка', code: 'BRANCH_LOCATION_EXISTS' } satisfies ApiResponse);
    }

    let hostApprovalStatus = 'NOT_REQUIRED';
    if (input.locationType === 'HOSTED_AT_CLINIC') {
      const host = await prisma.organization.findFirst({
        where: { id: input.hostOrganizationId, type: 'CLINIC', archivedAt: null },
        select: { id: true },
      });
      if (!host) return res.status(400).json({ ok: false, error: 'Организация-хозяин должна быть действующей клиникой' } satisfies ApiResponse);
      if (input.hostBranchId) {
        const hostBranch = await prisma.branch.findFirst({
          where: { id: input.hostBranchId, organizationId: host.id, active: true },
          select: { id: true },
        });
        if (!hostBranch) return res.status(400).json({ ok: false, error: 'Филиал не принадлежит выбранной клинике или неактивен' } satisfies ApiResponse);
      }
      hostApprovalStatus = 'PENDING';
    }

    const created = await prisma.partnerWorkLocation.create({
      data: {
        organizationId,
        branchId: input.branchId || null,
        locationType: input.locationType,
        name: input.name,
        city: input.city || null,
        address: input.address || null,
        latitude: input.latitude === undefined ? null : input.latitude,
        longitude: input.longitude === undefined ? null : input.longitude,
        contactPhone: input.contactPhone || null,
        serviceCategories: input.serviceCategories,
        serviceModes: input.serviceModes,
        serviceArea: input.serviceArea as any,
        workingHours: input.workingHours as any,
        hostOrganizationId: input.hostOrganizationId || null,
        hostBranchId: input.hostBranchId || null,
        hostApprovalStatus,
        publicationStatus: 'DRAFT',
        isAddressPublic: input.isAddressPublic,
        isContactPublic: input.isContactPublic,
        createdByUserId: req.user!.id,
      },
      include: {
        branch: { select: { id: true, name: true, city: true } },
        hostOrganization: { select: { id: true, name: true } },
        hostBranch: { select: { id: true, name: true, city: true } },
      },
    });
    await auditFromReq(req, { action: 'partner_work_location.created', entity: 'partner_work_location', entityId: created.id, details: { organizationId, locationType: created.locationType } });
    return res.status(201).json({ ok: true, data: created } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] location create', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось создать рабочую точку' } satisfies ApiResponse);
  }
});

partnerNetworkRouter.patch('/locations/:id', async (req: AuthRequest, res) => {
  const parsed = parsePartnerWorkLocationPatch(req.body);
  if (parsed.ok === false) return res.status(400).json({ ok: false, error: parsed.error } satisfies ApiResponse);
  try {
    const current = await prisma.partnerWorkLocation.findFirst({ where: { id: String(req.params.id), archivedAt: null } });
    if (!current) return res.status(404).json({ ok: false, error: 'Рабочая точка не найдена' } satisfies ApiResponse);
    const access = await authorizeLocationOwner(req.user!.id, current.id, 'staff.write');
    if (!access.allowed) return res.status(403).json({ ok: false, error: 'Нет права staff.write владельца организации' } satisfies ApiResponse);

    const updated = await prisma.partnerWorkLocation.update({
      where: { id: current.id },
      data: {
        ...parsed.data,
        // Any public profile change must be reviewed again before discovery.
        publicationStatus: 'DRAFT',
        ...(current.locationType === 'HOSTED_AT_CLINIC'
          && ['city', 'address', 'latitude', 'longitude'].some((key) => Object.prototype.hasOwnProperty.call(parsed.data, key))
          ? { hostApprovalStatus: 'PENDING' }
          : {}),
        reviewedAt: null,
        reviewedByUserId: null,
      } as any,
    });
    await auditFromReq(req, { action: 'partner_work_location.updated', entity: 'partner_work_location', entityId: updated.id, details: { organizationId: updated.organizationId } });
    return res.json({ ok: true, data: updated } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] location update', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось изменить рабочую точку' } satisfies ApiResponse);
  }
});

partnerNetworkRouter.post('/locations/:id/submit', async (req: AuthRequest, res) => {
  try {
    const current = await prisma.partnerWorkLocation.findFirst({
      where: { id: String(req.params.id), archivedAt: null },
      include: {
        branch: { select: { id: true, active: true, organizationId: true } },
        hostOrganization: { select: { id: true, archivedAt: true } },
        hostBranch: { select: { id: true, active: true, organizationId: true } },
      },
    });
    if (!current) return res.status(404).json({ ok: false, error: 'Рабочая точка не найдена' } satisfies ApiResponse);
    const access = await authorizeLocationOwner(req.user!.id, current.id, 'staff.write');
    if (!access.allowed) return res.status(403).json({ ok: false, error: 'Нет права staff.write владельца организации' } satisfies ApiResponse);
    if (current.publicationStatus === 'PENDING_REVIEW') return res.status(409).json({ ok: false, error: 'Рабочая точка уже ожидает проверки' } satisfies ApiResponse);
    if (current.locationType === 'OWN_BRANCH' && (!current.branch?.active || current.branch.organizationId !== current.organizationId)) {
      return res.status(409).json({ ok: false, error: 'Собственный филиал должен быть активным и принадлежать этой организации' } satisfies ApiResponse);
    }
    if (current.locationType === 'HOSTED_AT_CLINIC' && (
      current.hostApprovalStatus !== 'APPROVED'
      || !current.hostOrganization
      || Boolean(current.hostOrganization.archivedAt)
      || Boolean(current.hostBranchId && (!current.hostBranch?.active || current.hostBranch.organizationId !== current.hostOrganizationId))
    )) {
      return res.status(409).json({ ok: false, error: 'Сначала получите подтверждение действующей клиники и её активного филиала', code: 'HOST_APPROVAL_REQUIRED' } satisfies ApiResponse);
    }
    const updated = await prisma.partnerWorkLocation.update({
      where: { id: current.id },
      data: { publicationStatus: 'PENDING_REVIEW', reviewedAt: null, reviewedByUserId: null },
    });
    await auditFromReq(req, { action: 'partner_work_location.submitted', entity: 'partner_work_location', entityId: updated.id, details: { organizationId: updated.organizationId } });
    return res.json({ ok: true, data: updated } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] location submit', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось отправить рабочую точку на проверку' } satisfies ApiResponse);
  }
});

// Platform review is separate from partner self-service and cannot be invoked by a tenant owner.
partnerNetworkRouter.post('/locations/:id/review', requirePlatformOps, async (req: AuthRequest, res) => {
  const decision = String(req.body?.decision || '').trim().toUpperCase();
  if (!['APPROVE', 'REJECT', 'SUSPEND'].includes(decision)) {
    return res.status(400).json({ ok: false, error: 'decision должен быть APPROVE, REJECT или SUSPEND' } satisfies ApiResponse);
  }
  try {
    const current = await prisma.partnerWorkLocation.findFirst({ where: { id: String(req.params.id), archivedAt: null } });
    if (!current) return res.status(404).json({ ok: false, error: 'Рабочая точка не найдена' } satisfies ApiResponse);
    if (current.publicationStatus !== 'PENDING_REVIEW' && decision !== 'SUSPEND') {
      return res.status(409).json({ ok: false, error: 'Рабочая точка не ожидает публикации' } satisfies ApiResponse);
    }
    const publicationStatus = decision === 'APPROVE' ? 'VERIFIED' : decision === 'REJECT' ? 'REJECTED' : 'SUSPENDED';
    const updated = await prisma.partnerWorkLocation.update({
      where: { id: current.id },
      data: { publicationStatus, reviewedAt: new Date(), reviewedByUserId: req.user!.id },
    });
    await auditFromReq(req, { action: 'partner_work_location.reviewed', entity: 'partner_work_location', entityId: updated.id, details: { decision, organizationId: updated.organizationId } });
    return res.json({ ok: true, data: updated } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] location review', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось обработать проверку рабочей точки' } satisfies ApiResponse);
  }
});

// A partner can renew a rejected/revoked placement request; clinic consent remains explicit.
partnerNetworkRouter.post('/locations/:id/host-request', async (req: AuthRequest, res) => {
  try {
    const current = await prisma.partnerWorkLocation.findFirst({
      where: { id: String(req.params.id), archivedAt: null },
      include: {
        hostOrganization: { select: { id: true, type: true, archivedAt: true } },
        hostBranch: { select: { id: true, active: true, organizationId: true } },
      },
    });
    if (!current || current.locationType !== 'HOSTED_AT_CLINIC' || !current.hostOrganization
      || current.hostOrganization.type !== 'CLINIC' || current.hostOrganization.archivedAt) {
      return res.status(404).json({ ok: false, error: 'Рабочая точка с действующей клиникой-хозяином не найдена' } satisfies ApiResponse);
    }
    const access = await authorizeLocationOwner(req.user!.id, current.id, 'staff.write');
    if (!access.allowed) return res.status(403).json({ ok: false, error: 'Нет права staff.write в организации партнёра' } satisfies ApiResponse);
    if (current.hostApprovalStatus !== 'REJECTED') {
      return res.status(409).json({ ok: false, error: 'Повторный запрос доступен только после отказа или отзыва согласия' } satisfies ApiResponse);
    }
    if (current.hostBranchId && (!current.hostBranch?.active || current.hostBranch.organizationId !== current.hostOrganizationId)) {
      return res.status(409).json({ ok: false, error: 'Выбранный филиал клиники больше не активен' } satisfies ApiResponse);
    }
    const updated = await prisma.partnerWorkLocation.update({
      where: { id: current.id },
      data: { hostApprovalStatus: 'PENDING', publicationStatus: 'DRAFT' },
    });
    await auditFromReq(req, {
      action: 'partner_work_location.host_requested_again',
      entity: 'partner_work_location',
      entityId: updated.id,
      details: { hostOrganizationId: current.hostOrganizationId },
    });
    return res.json({ ok: true, data: updated } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] host request renew', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось повторно запросить согласие клиники' } satisfies ApiResponse);
  }
});

partnerNetworkRouter.post('/locations/:id/host-decision', async (req: AuthRequest, res) => {
  const decision = String(req.body?.decision || '').trim().toUpperCase();
  if (!['APPROVE', 'REJECT', 'REVOKE'].includes(decision)) {
    return res.status(400).json({ ok: false, error: 'decision должен быть APPROVE, REJECT или REVOKE' } satisfies ApiResponse);
  }
  try {
    const current = await prisma.partnerWorkLocation.findFirst({
      where: { id: String(req.params.id), archivedAt: null },
      include: { hostOrganization: { select: { id: true, type: true, archivedAt: true } } },
    });
    if (!current || current.locationType !== 'HOSTED_AT_CLINIC' || !current.hostOrganization || current.hostOrganization.archivedAt) {
      return res.status(404).json({ ok: false, error: 'Запрос на размещение в клинике не найден' } satisfies ApiResponse);
    }
    const authorized = await authorizeHostDecision(req.user!.id, current.hostOrganizationId!);
    if (!authorized) return res.status(403).json({ ok: false, error: 'Подтвердить размещение может только владелец или администратор принимающей клиники' } satisfies ApiResponse);
    if (decision === 'REVOKE' ? current.hostApprovalStatus !== 'APPROVED' : current.hostApprovalStatus !== 'PENDING') {
      return res.status(409).json({ ok: false, error: decision === 'REVOKE' ? 'Отозвать можно только действующее согласие' : 'Запрос уже обработан клиникой' } satisfies ApiResponse);
    }
    const updated = await prisma.partnerWorkLocation.update({
      where: { id: current.id },
      data: {
        hostApprovalStatus: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
        ...(decision === 'REVOKE' ? { publicationStatus: 'SUSPENDED' } : {}),
      },
    });
    await auditFromReq(req, {
      action: decision === 'APPROVE' ? 'partner_work_location.host_approved' : decision === 'REJECT' ? 'partner_work_location.host_rejected' : 'partner_work_location.host_revoked',
      entity: 'partner_work_location',
      entityId: updated.id,
      details: { hostOrganizationId: current.hostOrganizationId },
    });
    return res.json({ ok: true, data: updated } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] host decision', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось обработать запрос на размещение' } satisfies ApiResponse);
  }
});

// Host clinic controls the consent to operate a partner work point on its premises.
partnerNetworkRouter.get('/host-requests', async (req: AuthRequest, res) => {
  const organizationId = String(req.query.organizationId || '').trim();
  if (!organizationId) return res.status(400).json({ ok: false, error: 'organizationId обязателен' } satisfies ApiResponse);
  try {
    const access = await authorizeOrganization(req.user!.id, organizationId, 'staff.read', ['CLINIC']);
    if (!access.organization) return res.status(404).json({ ok: false, error: 'Клиника не найдена' } satisfies ApiResponse);
    if (!access.allowed && req.user?.role !== 'SUPERADMIN') {
      return res.status(403).json({ ok: false, error: 'Нет права staff.read в этой клинике' } satisfies ApiResponse);
    }
    const rows = await prisma.partnerWorkLocation.findMany({
      where: {
        hostOrganizationId: organizationId,
        locationType: 'HOSTED_AT_CLINIC',
        archivedAt: null,
      },
      include: {
        organization: { select: { id: true, name: true, type: true, logo: true } },
        hostBranch: { select: { id: true, name: true, city: true, active: true } },
      },
      orderBy: [{ hostApprovalStatus: 'asc' }, { updatedAt: 'desc' }],
      take: 200,
    });
    return res.json({
      ok: true,
      data: rows.map((row) => ({
        id: row.id,
        name: row.name,
        city: row.city,
        address: row.address,
        serviceCategories: row.serviceCategories,
        serviceModes: row.serviceModes,
        hostApprovalStatus: row.hostApprovalStatus,
        publicationStatus: row.publicationStatus,
        hostBranch: row.hostBranch,
        partner: row.organization,
      })),
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] host requests list', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить запросы на размещение' } satisfies ApiResponse);
  }
});

partnerNetworkRouter.post('/locations/:id/archive', async (req: AuthRequest, res) => {
  try {
    const current = await prisma.partnerWorkLocation.findFirst({ where: { id: String(req.params.id), archivedAt: null } });
    if (!current) return res.status(404).json({ ok: false, error: 'Рабочая точка не найдена' } satisfies ApiResponse);
    const access = await authorizeLocationOwner(req.user!.id, current.id, 'staff.write');
    if (!access.allowed) return res.status(403).json({ ok: false, error: 'Нет права staff.write владельца организации' } satisfies ApiResponse);
    const updated = await prisma.partnerWorkLocation.update({
      where: { id: current.id },
      data: { archivedAt: new Date(), publicationStatus: 'SUSPENDED' },
    });
    await auditFromReq(req, { action: 'partner_work_location.archived', entity: 'partner_work_location', entityId: updated.id, details: { organizationId: updated.organizationId } });
    return res.json({ ok: true, data: { id: updated.id, archivedAt: updated.archivedAt } } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] location archive', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось архивировать рабочую точку' } satisfies ApiResponse);
  }
});

export default partnerNetworkRouter;
