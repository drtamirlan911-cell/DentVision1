import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const routes = readFileSync(
  `${ROOT}/dentvision-backend/src/modules/partner-network/partnerNetwork.routes.ts`,
  'utf8',
);
const schema = readFileSync(
  `${ROOT}/dentvision-backend/prisma/schema.prisma`,
  'utf8',
);
const migration = readFileSync(
  `${ROOT}/dentvision-backend/prisma/migrations/20261221150000_partner_work_location_services/migration.sql`,
  'utf8',
);

describe('partner location service availability contracts', () => {
  it('maps existing diagnostic, medical and dental catalogs instead of creating a second catalog', () => {
    expect(schema).toContain('model PartnerWorkLocationService {');
    expect(schema).toContain('diagnosticStudy DiagnosticStudy?');
    expect(schema).toContain('laboratoryTest LaboratoryTest?');
    expect(schema).toContain('dentalLabService DentalLabService?');
    expect(schema).not.toContain('model PartnerServiceCatalogItem {');
  });

  it('enforces exactly one existing vertical catalog foreign key and nonnegative price overrides', () => {
    expect(migration).toContain('partner_work_location_services_vertical_check');
    expect(migration).toContain('"diagnostic_study_id" IS NOT NULL');
    expect(migration).toContain('"laboratory_test_id" IS NOT NULL');
    expect(migration).toContain('"dental_lab_service_id" IS NOT NULL');
    expect(migration).toContain('"price_minor_override" >= 0');
    expect(migration).toContain('WHERE "is_active" = true');
  });

  it('returns service candidates only from the authorized organization legacy entity', () => {
    const start = routes.indexOf("partnerNetworkRouter.get('/locations/:id/service-candidates'");
    const end = routes.indexOf("partnerNetworkRouter.put('/locations/:id/services'", start);
    const route = routes.slice(start, end);
    expect(route).toContain("authorizeLocationOwner(req.user!.id, String(req.params.id), 'staff.read')");
    expect(route).toContain('partnerServiceCatalog(access.location.organization)');
    expect(route).toContain('prisma.partnerWorkLocationService.findMany');
    expect(route).toContain('where: { locationId: access.location.id, isActive: true }');
    expect(route).toContain('mapping.vertical +');
    const catalogStart = routes.indexOf('async function partnerServiceCatalog');
    const catalogEnd = routes.indexOf('function publicLocationProjection', catalogStart);
    const catalog = routes.slice(catalogStart, catalogEnd);
    expect(catalog).toContain("where: { centerId: organization.originalId, active: true }");
    expect(catalog).toContain("where: { labId: organization.originalId, active: true }");
  });

  it('validates vertical and source service ownership before replacing location availability', () => {
    const start = routes.indexOf("partnerNetworkRouter.put('/locations/:id/services'");
    const end = routes.indexOf("partnerNetworkRouter.get('/locations'", start);
    const route = routes.slice(start, end);
    expect(route).toContain("authorizeLocationOwner(req.user!.id, String(req.params.id), 'staff.write')");
    expect(route).toContain('serviceVerticalAllowedForPartner');
    expect(route).toContain('centerId: location.organization.originalId');
    expect(route).toContain('labId: location.organization.originalId');
    expect(route).toContain('active: true');
    expect(route).toContain('pg_advisory_xact_lock');
    expect(route).toContain('await tx.$executeRawUnsafe(');
    expect(route).not.toMatch(/tx\.\$queryRawUnsafe\(\s*'SELECT pg_advisory_xact_lock/);
    expect(route).toContain('updateMany');
    expect(route).toContain('createMany');
    expect(route).not.toContain('deleteMany');
  });

  it('only publishes active catalog services and can filter by an actual service name or ID', () => {
    const start = routes.indexOf("partnerNetworkRouter.get('/directory'");
    const end = routes.indexOf("partnerNetworkRouter.get('/locations/:id/service-candidates'", start);
    const route = routes.slice(start, end);
    expect(route).toContain("where: { isActive: true }");
    expect(route).toContain('diagnosticStudy: { name: { contains: serviceName');
    expect(route).toContain('laboratoryTest: { name: { contains: serviceName');
    expect(route).toContain('dentalLabService: { name: { contains: serviceName');
    expect(route).toContain('services: {');
    expect(route).toContain('where: { isActive: true }');
    expect(routes).toContain('services: (location.services || []).map(publicServiceProjection).filter(Boolean)');
  });
});
