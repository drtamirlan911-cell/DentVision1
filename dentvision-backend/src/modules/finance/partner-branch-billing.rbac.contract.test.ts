import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/finance/finance.routes.ts'),
  'utf8',
);

describe('partner branch invoice IAM contract', () => {
  it('resolves current organization-scoped permission policy instead of trusting a role grant list', () => {
    const start = source.indexOf('async function hasPartnerFinanceReadPermission');
    const end = source.indexOf('/** Partner owners/finance roles', start);
    const helper = source.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(helper).toContain('resolveUserPermissionPolicy(userId, organizationId)');
    expect(helper).toContain("denied.has('billing.read')");
    expect(helper).toContain("permissionsSatisfy(permissions, 'billing.read')");
    expect(helper).not.toContain('prisma.personRole.findMany');
  });

  it('does not let a personal billing.read DENY be bypassed by a role billing.manage grant', () => {
    const start = source.indexOf('async function hasPartnerFinanceReadPermission');
    const end = source.indexOf('/** Partner owners/finance roles', start);
    const helper = source.slice(start, end);
    expect(helper).toContain("if (denied.has('billing.read') || denied.has('finance.read')) return false");
    expect(helper).toContain("permissionsSatisfy(permissions, 'finance.read')");
  });

  it('keeps invoice queries constrained to the confirmed active organization', () => {
    const start = source.indexOf("financeRouter.get('/partner-branch-billing/invoices'");
    const end = source.indexOf("financeRouter.post('/partner-branch-billing/invoices'", start);
    const route = source.slice(start, end);
    expect(route).toContain('organizationId: activeOrganizationId');
    expect(route).toContain('queryOrganizationId !== activeOrganizationId');
    expect(route).toContain('hasPartnerFinanceReadPermission(req.user!.id, activeOrganizationId)');
  });
});
