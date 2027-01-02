import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const routes = readFileSync(`${ROOT}/dentvision-backend/src/modules/lab/labPlatform.routes.ts`, 'utf8');
const schema = readFileSync(`${ROOT}/dentvision-backend/prisma/schema.prisma`, 'utf8');
const migration = readFileSync(`${ROOT}/dentvision-backend/prisma/migrations/20261221180000_lab_order_partner_network_assignment/migration.sql`, 'utf8');
const labPage = readFileSync(`${ROOT}/src/pages/crm/Lab.tsx`, 'utf8');
const api = readFileSync(`${ROOT}/src/utils/labPlatformApi.ts`, 'utf8');
const assignmentOptions = readFileSync(`${ROOT}/dentvision-backend/src/modules/partner-network/partnerConnections.routes.ts`, 'utf8');

describe('clinic dental-lab partner-network assignment', () => {
  it('persists exact connection, location, mapping, agreement version and tiyn price on LabOrder', () => {
    const start = schema.indexOf('model LabOrder {');
    const end = schema.indexOf('@@map("lab_orders")', start);
    const model = schema.slice(start, end);
    for (const field of ['partnerConnectionId', 'partnerWorkLocationId', 'partnerServiceMappingId', 'partnerAgreementId', 'partnerAgreementVersion', 'partnerPriceMinorSnapshot']) {
      expect(model).toContain(field);
    }
    expect(migration).toContain('lab_orders_partner_assignment_complete_check');
    expect(migration).toContain('lab_orders_partner_price_snapshot_check');
  });

  it('requires active bilateral connection, verified location, host consent and an active dental service mapping', () => {
    const start = routes.indexOf("labPlatformRouter.post('/assign'");
    const end = routes.indexOf("labPlatformRouter.", start + 60);
    const route = routes.slice(start, end < 0 ? routes.length : end);
    expect(route).toContain("status: 'ACTIVE'");
    expect(route).toContain("publicationStatus: 'VERIFIED'");
    expect(route).toContain("hostApprovalStatus: 'APPROVED'");
    expect(route).toContain("vertical: 'DENTAL_LAB_SERVICE'");
    expect(route).toContain('connection.scopes.some');
    expect(route).toContain('partnerPriceMinorSnapshot: priceMinor');
    expect(route).toContain('PARTNER_CONNECTION_SCOPE_DENIED');
    expect(route).toContain('LAB_PARTNER_ASSIGNMENT_INCOMPLETE');
    expect(route).toContain('canExchangeClinicalReferralData(clinicOrganization.settings)');
    expect(route).toContain('CLINIC_VERIFICATION_REQUIRED');
  });

  it('shows only the selected branch scope and sends all assignment identifiers from the clinic UI', () => {
    expect(labPage).toContain('api.getPartnerReferralAssignmentOptions(clinicOrganizationId, transferBranchId)');
    expect(labPage).toContain("partner.partner?.type === 'DENTAL_LAB'");
    expect(labPage).toContain('partnerConnectionId: choice.partner.connectionId');
    expect(labPage).toContain('partnerWorkLocationId: choice.location.locationId');
    expect(labPage).toContain('partnerServiceMappingId: choice.service.mappingId');
    expect(api).toContain('partnerServiceMappingId: string');
  });

  it('includes dental laboratories and their existing catalogue services in assignment options', () => {
    expect(assignmentOptions).toContain('const isDentalLab');
    expect(assignmentOptions).toContain('mapping.dentalLabService');
    expect(assignmentOptions).toContain("type: isDiagnosticCenter ? 'DIAGNOSTIC_CENTER' : isMedicalLab ? 'MEDICAL_LAB' : 'DENTAL_LAB'");
    expect(assignmentOptions).toContain('const basePrice = cataloguePrice.price ?? cataloguePrice.defaultPrice');
  });

  it('uses exact tiyn agreement price when issuing the invoice', () => {
    expect(routes).toContain('order.partnerPriceMinorSnapshot ??');
    expect(routes).toContain('amountMinor: invoiceAmountMinor');
  });
});
