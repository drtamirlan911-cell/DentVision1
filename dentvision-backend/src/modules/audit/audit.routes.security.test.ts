import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/audit/audit.routes.ts'), 'utf8');
const start = source.indexOf("auditRouter.post('/backup'");
const end = source.indexOf('\n\nexport { auditRouter };', start);
const route = source.slice(start, end);

describe('platform owner audit isolation', () => {
  it('allows the owner to read only explicitly classified platform events', () => {
    expect(source).toContain("const isPlatformOwner = req.user!.role === 'PLATFORM_OWNER';");
    expect(source).toContain("where.scopeType = 'PLATFORM';");
    expect(source).toContain("where.scopeId = 'platform';");
    expect(source).not.toContain("where.clinicId = null;");
    expect(source).toContain("if (!clinicId && !organizationId && !isSuperAdmin && !isPlatformOwner)");
  });

  it('isolates clinic and independent partner audit workspaces', () => {
    expect(source).toContain("const isSuperAdmin = req.user!.role === 'SUPERADMIN';");
    expect(source).toContain("where.scopeType = 'CLINIC';");
    expect(source).toContain("where.scopeId = clinicId;");
    expect(source).toContain("where.scopeType = 'ORGANIZATION';");
    expect(source).toContain("where.scopeId = organizationId;");
  });

  it('keeps cross-tenant investigation exclusive to Super Admin', () => {
    expect(source).toContain("if (!clinicId && !organizationId && !isSuperAdmin && !isPlatformOwner)");
    expect(source).toContain("else if (isPlatformOwner)");
  });
});

describe('clinic backup export security boundary', () => {
  it('requires the dedicated backup permission in addition to the audit router boundary', () => {
    expect(source).toContain("auditRouter.use(requirePermission('audit.read'))");
    expect(route).toContain("auditRouter.post('/backup', requirePermission('backup.read')");
  });

  it('binds tenant exports to the active authenticated clinic and canonical organization role', () => {
    expect(route).toContain("String(req.user!.clinicId || '').trim()");
    expect(route).toContain('resolveClinicBranchAccess({');
    expect(route).toContain('organizationId: req.user!.organizationId');
    expect(route).toContain("access.roleScope !== 'ORGANIZATION'");
    expect(route).toContain('access.allowedBranchIds.length === 0');
    expect(route).toContain("const requestedClinicId = typeof req.body?.clinicId === 'string' ? req.body.clinicId.trim() : '';");
    expect(route).toContain('? (requestedClinicId || String(req.user!.clinicId || \'\').trim())');

  });

  it('limits patient and related clinical rows to the active branch allow-list', () => {
    expect(route).toContain('branchId: { in: allowedBranchIds }');
    expect(route).toContain('const patientIds = patients.map((patient) => patient.id)');
    expect(route).toContain('patientId: { in: patientIds }');
    expect(route).toContain('branchId: branchWhere');
    expect(route).toContain('excludedPatientRecords');
    expect(route).toContain('excludedRecords');
    expect(route).toContain('{ branchId: null, patientId: { in: patientIds } }');
    expect(route).toContain('{ clinicId, patientId: { in: patientIds } }');
  });

  it('audits the exported scope and does not report the download as a verified restore', () => {
    expect(route).toContain("action: 'BACKUP_CREATED'");
    expect(route).toContain('scope: backup.metadata.scope');
    expect(route).toContain('excludedPatientRecords: backup.metadata.excludedPatientRecords');
    expect(route).toContain('omittedConfiguration: [\'clinic.settings\', \'branch.settings\']');
    expect(route).toContain('allowedBranchIds\n        ? Promise.resolve([])\n        : prisma.order.findMany');
    expect(route).toContain('allowedBranchIds\n        ? Promise.resolve([])\n        : prisma.auditLog.findMany');
    expect(route).toContain('warnings: [');
  });
});
