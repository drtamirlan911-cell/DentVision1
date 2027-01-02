import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('medical lab branch isolation contract', () => {
  const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/lab/medicalLab.routes.ts'), 'utf8');

  it('checks branch membership for clinic medical-lab orders', () => {
    expect(source).toContain("from '../../lib/clinicBranchAccess.js'");
    expect(source).toContain('await resolveClinicBranchAccess({');
    expect(source).toContain('requestedBranchId: requestedBranchId || undefined');
    expect(source).toContain("access.roleScope === 'ORGANIZATION'");
    expect(source).toContain("const organizationWide = access.roleScope === 'ORGANIZATION' && access.branchId === null");
    expect(source).toContain('if (!organizationWide && !branchIds.length) return false;');
    expect(source).toContain('const orderBranchId = order.clinicBranchId || patient.branchId');
    expect(source).toContain('o."clinicId" = $1');
    expect(source).not.toContain('o."clinicId" = ${args.length}');
    expect(source).toContain('o."labId" = $1');
    expect(source).not.toContain('o."labId" = ${args.length}');
    expect(source).toContain('o."clinicBranchId" = ANY($${allowedBranchesParam}::text[])');
    expect(source).toContain('o."clinicBranchId" IS NULL');
    const branchPlaceholderDeclaration = "const patientBranchPlaceholder = " + "'" + String.fromCharCode(36) + "'" + " + String(allowedBranchesParam);";
    expect(source).toContain(branchPlaceholderDeclaration);
    expect(source).not.toContain('p."branchId" = ANY(${allowedBranchesParam}::text[])');
    expect(source).toContain('const branchInput = {');
    expect(source).toContain('requestedBranchId: requestedBranchId || undefined');
    expect(source).toContain('allowUnselectedBranchList: true');
    expect(source).toContain("permissionsSatisfy(new Set(permissionPolicy.permissions), 'lab.read')");
    expect(source).toContain("requirePermission('patient.read', 'lab.write')");
    expect(source).toContain("async function requireMedicalLabOrderReadContext(req: AuthRequest, res: Response, next: NextFunction)");
    expect(source).toContain("!permissionPolicy.denied.includes('billing.read')");
    expect(source).toContain('partnerPriceMinorSnapshot: canReadFinancialDetails');
    expect(source).toContain("const canReadFinance = capabilities.includes('finance.read')");
    expect(source).toContain("const canReadDirectCustomerIdentity = capabilities.includes('intake.read')");
    expect(source).toContain("...(!canReadDirectCustomerIdentity ? {");
    expect(source).not.toContain('const branchIds = (req.user?.branchIds ?? []).filter(Boolean)');
  });
