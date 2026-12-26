import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { branchMatchesOrganization, isBranchContextRecoveryPath, isOrganizationBranchManagerRoleKey, isOrganizationWidePartnerRoleKey, mergeBranchIds, resolveAssignedBranchId, shouldHydrateTenantContext, shouldRejectUnassignedBranchSelection, shouldUseLegacyClinicFallback } from './auth.js';

const authSource = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/middleware/auth.ts'), 'utf8');

describe('global platform-owner context boundary', () => {
  it('never hydrates tenant claims for PLATFORM_OWNER, even when legacy memberships exist', () => {
    expect(shouldHydrateTenantContext('PLATFORM_OWNER', false)).toBe(false);
  });

  it('preserves tenant hydration for clinic operators and normal guest behavior', () => {
    expect(shouldHydrateTenantContext('OWNER', false)).toBe(true);
    expect(shouldHydrateTenantContext('SUPERADMIN', false)).toBe(true);
    expect(shouldHydrateTenantContext('OWNER', true)).toBe(false);
  });
});

describe('canonical partner organization branch scope', () => {
  it.each([
    'DIAGNOSTIC_OWNER', 'DIAGNOSTIC_ADMIN', 'DIAGNOSTIC_FINANCE', 'DIAGNOSTIC_QUALITY',
    'MEDICAL_LAB_OWNER', 'MEDICAL_LAB_ADMIN', 'MEDICAL_LAB_FINANCE', 'MEDICAL_LAB_QUALITY',
    'DENTAL_LAB_OWNER', 'DENTAL_LAB_ADMIN', 'QC_SPECIALIST', 'LAB_FINANCE',
    'diagnostic.finance', 'medical_lab.quality',
  ])('treats organization-scoped partner role as organization branch scope: %s', (role) => {
    expect(isOrganizationWidePartnerRoleKey(role)).toBe(true);
  });

  it.each([
    'DIAGNOSTIC_MANAGER', 'DIAGNOSTIC_OPERATOR', 'RADIOLOGIST',
    'MEDICAL_LAB_MANAGER', 'MEDICAL_LAB_TECHNICIAN', 'MEDICAL_LAB_VALIDATOR',
    'DENTAL_LAB_MANAGER', 'DENTAL_TECHNICIAN', 'CAD_DESIGNER',
    'diagnostic.manager', 'dental_technician',
  ])('keeps branch/assigned/own roles scoped to their assignments: %s', (role) => {
    expect(isOrganizationWidePartnerRoleKey(role)).toBe(false);
  });

  it('hydrates the organization-wide branch allow-list from canonical role scope, not only OWNER/ADMIN enum roles', () => {
    expect(authSource).toContain('activeOrganizationRoleKeys.some(isOrganizationWidePartnerRoleKey)');
    expect(authSource).toContain("|| hasOrganizationWidePartnerScope");
    expect(authSource).toContain('roleKeys.some(isOrganizationWidePartnerRoleKey)');
  });
});

describe('request session revocation boundary', () => {
  it('rejects tokens without a session and checks the user-owned active session before role/context hydration', () => {
    expect(authSource).toContain("if (!payload.sessionId) return res.status(401)");
    expect(authSource).toContain('await hasActiveSession(payload.sessionId, user.id)');
    expect(authSource).toContain("Сессия истекла или отозвана");
    expect(authSource).toContain("return res.status(401).json({ ok: false, error: 'Unable to verify session' })");
  });
});

describe('mergeBranchIds', () => {
  it('combines universal and legacy branch assignments without duplicates', () => {
    expect(mergeBranchIds(['branch-a', 'branch-b'], ['branch-b', 'branch-c'])).toEqual([
      'branch-a',
      'branch-b',
      'branch-c',
    ]);
  });

  it('drops empty branch ids', () => {
    expect(mergeBranchIds(['', 'branch-a'], ['', 'branch-b'])).toEqual(['branch-a', 'branch-b']);
  });
});


describe('legacy clinic claim fallback', () => {
  it('does not override a verified active partner organization with a retained clinicId', () => {
    expect(shouldUseLegacyClinicFallback('org-diagnostic-center', null)).toBe(false);
    expect(shouldUseLegacyClinicFallback('org-laboratory', undefined)).toBe(false);
  });

  it('keeps the legacy clinic fallback when no organization or clinic context was resolved', () => {
    expect(shouldUseLegacyClinicFallback(null, null)).toBe(true);
    expect(shouldUseLegacyClinicFallback(undefined, undefined)).toBe(true);
  });

  it('does not fall back to a retained clinic membership when a supplied organization claim is no longer verified', () => {
    expect(shouldUseLegacyClinicFallback(null, null, true)).toBe(false);
    expect(shouldUseLegacyClinicFallback(undefined, undefined, true)).toBe(false);
  });

  it('does not re-resolve a clinic when a clinic context is already active', () => {
    expect(shouldUseLegacyClinicFallback('org-clinic', 'clinic-1')).toBe(false);
    expect(shouldUseLegacyClinicFallback(null, 'clinic-1')).toBe(false);
  });
});


describe('revoked branch context recovery policy', () => {
  it('allows identity/context recovery when an active assignment has been revoked', () => {
    expect(shouldRejectUnassignedBranchSelection('/api/iam/me/contexts', false, false)).toBe(false);
    expect(shouldRejectUnassignedBranchSelection('/api/iam/switch-context', false, false)).toBe(false);
    expect(shouldRejectUnassignedBranchSelection('/api/auth/refresh', false, false)).toBe(false);
  });

  it('continues to deny operational requests for an unassigned branch', () => {
    expect(shouldRejectUnassignedBranchSelection('/api/patients', false, false)).toBe(true);
    expect(shouldRejectUnassignedBranchSelection('/api/finance/invoices', false, false)).toBe(true);
  });

  it('does not interfere with organization managers or users with a live assignment', () => {
    expect(shouldRejectUnassignedBranchSelection('/api/patients', true, false)).toBe(false);
    expect(shouldRejectUnassignedBranchSelection('/api/patients', false, true)).toBe(false);
  });

  it('does not reinstate stale branch or organization claims during recovery', () => {
    const roleGuard = authSource.slice(
      authSource.indexOf('const scopedRole = resolveActivePersonRole'),
      authSource.indexOf('effectiveOrgId = payload.organizationId'),
    );
    expect(roleGuard).toContain('if (!isBranchContextRecoveryPath(requestPath))');

    const assignmentGuard = authSource.slice(
      authSource.indexOf('const hasActiveBranchAssignment'),
      authSource.indexOf('if (person.organization.type ==='),
    );
    expect(assignmentGuard).toContain('shouldRejectUnassignedBranchSelection');
    expect(assignmentGuard).toContain('hasOrganizationBranchScope')
    expect(assignmentGuard).toContain('hasActiveBranchAssignment')
    expect(assignmentGuard).toContain('if (hasOrganizationBranchScope || hasActiveBranchAssignment) effectiveBranchId = payload.branchId')
    expect(assignmentGuard.indexOf('shouldRejectUnassignedBranchSelection')).toBeLessThan(assignmentGuard.indexOf('effectiveBranchId = payload.branchId'));
  });
});

describe('archived branch recovery policy', () => {
  it('allows identity/context recovery but not operational APIs', () => {
    expect(isBranchContextRecoveryPath('/api/auth/me')).toBe(true);
    expect(isBranchContextRecoveryPath('/api/auth/refresh')).toBe(true);
    expect(isBranchContextRecoveryPath('/api/auth/logout')).toBe(true);
    expect(isBranchContextRecoveryPath('/api/iam/me/contexts')).toBe(true);
    expect(isBranchContextRecoveryPath('/api/iam/switch-context')).toBe(true);
    expect(isBranchContextRecoveryPath('/api/patients')).toBe(false);
    expect(isBranchContextRecoveryPath('/api/appointments')).toBe(false);
    expect(isBranchContextRecoveryPath('/api/finance/invoices')).toBe(false);
  });

  it.each(['PLATFORM_OWNER', 'platform.admin', 'platform_support_owner', 'PLATFORM_SUPPORT_ADMIN', 'SUPERADMIN'])(
    'never treats platform governance role %s as a tenant branch manager',
    (role) => {
      expect(isOrganizationBranchManagerRoleKey(role)).toBe(false);
    },
  );

  it('recognizes organization owners/admins but not branch staff as archive managers', () => {
    expect(isOrganizationBranchManagerRoleKey('owner')).toBe(true);
    expect(isOrganizationBranchManagerRoleKey('diagnostic_owner')).toBe(true);
    expect(isOrganizationBranchManagerRoleKey('diagnostic.owner')).toBe(true);
    expect(isOrganizationBranchManagerRoleKey('medical_lab_admin')).toBe(true);
    expect(isOrganizationBranchManagerRoleKey('doctor')).toBe(false);
    expect(isOrganizationBranchManagerRoleKey('employer_recruiter')).toBe(false);
  });
});


describe('organization-wide active branch context', () => {
  it('hydrates OWNER/ADMIN branch lists from active branches only', () => {
    const source = authSource;
    expect(source).toContain('const hasOrganizationBranchScope')
    expect(source).toContain('organizationWideBranchIds = activeBranches.map((branch) => branch.id)')
    expect(source).toContain('hasOrganizationWidePartnerScope')
    expect(source).toContain('organizationWideBranchIds');
    expect(source).toContain('WHERE "organization_id" = ${effectiveOrgId} AND "active" = true');
    expect(source).toContain('WHERE "clinic_id" = ${effectiveClinicId} AND "active" = true');
    expect(source).toContain('const clinicAssignedBranchIds = mergeBranchIds(unifiedBranchIds, legacyBranchIds)');
    expect(source).toContain('const branchIds = mergeBranchIds(clinicAssignedBranchIds, organizationWideBranchIds)');
    expect(source).toContain('const assignedBranchId = resolveAssignedBranchId(');
    expect(source).toContain('organizationWideBranchIds');
    expect(source).not.toContain('(clinicAssignedBranchIds.length === 1 ? clinicAssignedBranchIds[0] : undefined)');
    expect(source).not.toContain('const assignedBranchId = unifiedBranchIds[0] || legacyAssignedBranchId');
  });
});


describe('legacy branch organization mapping', () => {
  it('accepts a clinic_id mapping only when organization_id is absent', () => {
    const clinic = { id: 'org-clinic', type: 'CLINIC', originalId: 'clinic-1' };
    expect(branchMatchesOrganization({ organizationId: 'org-clinic', clinicId: 'clinic-1' }, clinic)).toBe(true);
    expect(branchMatchesOrganization({ organizationId: null, clinicId: 'clinic-1' }, clinic)).toBe(true);
  });

  it('fails closed for a branch mapped to another organization or another clinic', () => {
    const clinic = { id: 'org-clinic', type: 'CLINIC', originalId: 'clinic-1' };
    expect(branchMatchesOrganization({ organizationId: 'org-other', clinicId: 'clinic-1' }, clinic)).toBe(false);
    expect(branchMatchesOrganization({ organizationId: null, clinicId: 'clinic-2' }, clinic)).toBe(false);
    expect(branchMatchesOrganization({ organizationId: null, clinicId: 'clinic-1' }, { id: 'org-lab', type: 'LABORATORY', originalId: 'clinic-1' })).toBe(false);
  });
});


describe('organization-wide active branch allow-list', () => {
  it('includes legacy clinic branches only when organization_id is null and clinic_id matches the clinic originalId', () => {
    expect(authSource).toContain('"organization_id" IS NULL AND "clinic_id" = ${effectiveOrgOriginalId}');
    expect(authSource).toContain('"organization_id" = ${effectiveOrgId}');
    expect(authSource).toContain('"active" = true');
  });
  it('accepts only an active legacy ClinicMember assignment for the selected clinic branch', () => {
    expect(authSource).toContain('membership.clinicId === person.organization.originalId');
    expect(authSource).toContain('membership.branchId === payload.branchId');
    expect(authSource).toContain('membership.branch?.active === true');
  });

});


describe('assigned branch selector', () => {
  it('honours an explicitly selected branch', () => {
    expect(resolveAssignedBranchId('branch-b', ['branch-a'], ['branch-a', 'branch-b'])).toBe('branch-b');
  });

  it('does not infer a selected branch from one technical membership when organization access spans multiple branches', () => {
    expect(resolveAssignedBranchId(undefined, ['branch-a'], ['branch-a', 'branch-b'])).toBeUndefined();
  });

  it('uses the only active organization branch when the choice is unambiguous', () => {
    expect(resolveAssignedBranchId(undefined, [], ['branch-a'])).toBe('branch-a');
  });

  it('keeps the compatibility hint for a narrow role assigned to one branch', () => {
    expect(resolveAssignedBranchId(undefined, ['branch-a'], [])).toBe('branch-a');
  });

  it('does not pick the first branch for a narrow role with multiple assignments', () => {
    expect(resolveAssignedBranchId(undefined, ['branch-a', 'branch-b'], [])).toBeUndefined();
  });
});
