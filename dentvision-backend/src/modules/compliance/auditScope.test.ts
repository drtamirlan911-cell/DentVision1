import { describe, expect, it } from 'vitest';
import { resolveAuditScope } from './auditScope.js';

describe('audit event scope classification', () => {
  it('classifies owner and Super Admin global actions as platform scope', () => {
    expect(resolveAuditScope({ role: 'PLATFORM_OWNER' })).toEqual({ scopeType: 'PLATFORM', scopeId: 'platform' });
    expect(resolveAuditScope({ role: 'SUPERADMIN' })).toEqual({ scopeType: 'PLATFORM', scopeId: 'platform' });
  });

  it('keeps clinic events in the exact clinic scope', () => {
    expect(resolveAuditScope({ role: 'OWNER', clinicId: 'clinic-7', organizationId: 'org-1' }))
      .toEqual({ scopeType: 'CLINIC', scopeId: 'clinic-7' });
  });

  it('keeps independent partner events in their organization scope', () => {
    expect(resolveAuditScope({ role: 'DIAGNOSTIC_OWNER', organizationId: 'org-9' }))
      .toEqual({ scopeType: 'ORGANIZATION', scopeId: 'org-9' });
  });

  it('classifies platform admin APIs but does not infer scope for unknown legacy events', () => {
    expect(resolveAuditScope({ action: 'admin.platform_admin.created' }))
      .toEqual({ scopeType: 'PLATFORM', scopeId: 'platform' });
    expect(resolveAuditScope({ role: 'DOCTOR' }))
      .toEqual({ scopeType: 'UNSCOPED', scopeId: null });
  });
});
