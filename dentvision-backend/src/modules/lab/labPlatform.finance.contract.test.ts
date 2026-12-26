import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const routes = read('dentvision-backend/src/modules/lab/labPlatform.routes.ts');
const authorization = read('dentvision-backend/src/modules/lab/labPlatform.authorization.ts');
const payoutService = read('dentvision-backend/src/modules/finance/payout.service.ts');
const api = read('src/utils/labPlatformApi.ts');
const ui = read('src/pages/diagnostics/DentalLabPlatform.tsx');
const workspaceNavigation = [
  read('src/lib/workspaceNavigation.ts'),
  read('src/lib/partnerWorkspaceNavigation.ts'),
].join('\n');

describe('Dental Laboratory Finance Hub and payout boundaries', () => {
  it('scopes wallet, available balance, payouts and economics to the resolved lab membership', () => {
    const start = routes.indexOf("labPlatformRouter.get('/finance'");
    const end = routes.indexOf("labPlatformRouter.post('/payouts'", start);
    const route = routes.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(route).toContain('resolveLab(req)');
    expect(route).toContain("!hasLabPermission(membership, 'billing.read')");
    expect(route).toContain("!hasLabPermission(membership, 'billing.read')");
    expect(route).toContain("canRequestPayout: scope.kind === 'organization'");
    expect(route).toContain("hasLabPermission(membership, 'billing.manage')");
    expect(route).toContain("getOrCreateWallet('PARTNER', membership.labId)");
    expect(route).toContain('availableBalanceMinor(wallet.id)');
    expect(route).toContain('where: { walletId: wallet.id }');
    expect(route).toContain("vertical: 'DENTAL_LAB'");
    expect(route).toContain('partnerId: membership.labId');
    expect(route).not.toContain('req.body');
  });

  it('creates a payout request only for the active partner wallet and records an audit entry', () => {
    const start = routes.indexOf("labPlatformRouter.post('/payouts'");
    const end = routes.indexOf("labPlatformRouter.get('/orders'", start);
    const route = routes.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(route).toContain('resolveLab(req)');
    expect(route).toContain("!hasLabPermission(membership, 'billing.manage')");
    expect(route).toContain("!hasLabPermission(membership, 'billing.manage')");
    expect(route).toContain('parseTengeToMinor(rawAmount)');
    expect(route).toContain("ownerType: 'PARTNER', ownerId: membership.labId");
    expect(route).toContain('prisma.$transaction(async (tx) =>');
    expect(route).toContain("requestPayout({ ownerType: 'PARTNER', ownerId: membership.labId, amountMinor, idempotencyKey: req.get('Idempotency-Key') || undefined }, tx)");
    expect(route).toContain('DENTAL_LAB_PAYOUT_REQUESTED');
    expect(route).toContain('}, tx);');
    expect(route).toContain('PayoutError');
    expect(route).not.toContain('transitionPayout(');
    expect(route).not.toContain('tx.wallet.update(');
  });

  it('isolates finance permissions from production and logistics roles', () => {
    expect(authorization).toContain('export function canLabManageFinance');
    expect(authorization).toContain('export function canLabReadFinance');
    expect(authorization).toContain('LAB_ORGANIZATION_WIDE_ROLES.has(normalized) || LAB_FINANCE_ROLES.has(normalized)');
    expect(authorization).toContain("const LAB_FINANCE_ROLES = new Set(['lab_finance', 'finance', 'accountant'])");
    expect(authorization).toContain("['owner', 'director', 'lab_manager'].includes(normalized) || LAB_FINANCE_ROLES.has(normalized)");
  });

  it('notifies only members of the laboratory partner wallet when payout state changes', () => {
    const start = payoutService.indexOf('async function resolvePayoutRequesterUserIds');
    const end = payoutService.indexOf('/** Tell the person who asked', start);
    const resolver = payoutService.slice(start, end);
    expect(resolver).toContain("ownerType === 'PARTNER'");
    expect(resolver).toContain('db.laboratoryMember.findMany');
    expect(resolver).toContain('db.organization.findFirst');
    expect(resolver).toContain('db.personRole.findMany');
    expect(resolver).toContain("medical_lab_finance");
    expect(resolver).toContain("dental_lab_owner");
    // Verify the de-duplication path while allowing formatting and line wrapping
    // to evolve without breaking this source-level contract.
    expect(resolver).toMatch(
      /const candidateUserIds\s*=\s*\[\.\.\.new Set\(\s*\[\.\.\.legacyLabMembers,\s*\.\.\.legacyDiagnosticMembers\]\.map\(\(member\) => member\.userId\)\.concat\(canonicalUserIds\),\s*\)\]/,
    );
    expect(resolver).toContain('permissionKeysBlockedBy(key)');
    expect(resolver).toContain("permissionsSatisfy(effective, 'billing.read')");
    expect(resolver).toContain('labId: ownerId');
    expect(resolver).toContain("role: { in: ['owner', 'admin', 'manager', 'director', 'lab_manager', 'lab_finance', 'finance', 'accountant'] }");
  });

  it('loads effective organization IAM policy before using legacy dental-lab workflow roles', () => {
    expect(routes).toContain('resolveUserPermissionPolicy(user.id, organizationId)');
    expect(routes).toContain('effectivePermissions: permissionPolicy.permissions');
    expect(routes).toContain('deniedPermissions: permissionPolicy.denied');
    expect(routes).toContain('hasLabEffectivePermission');
    expect(routes).toContain("!hasLabPermission(membership, 'lab.read')");
    expect(routes).toContain("!hasLabPermission(membership, 'lab.write')");
  });

  it('gates independent B2B enquiries and order transitions with canonical lab permissions', () => {
    const inquiryStart = routes.indexOf("labPlatformRouter.get('/inquiries'");
    const inquiryEnd = routes.indexOf("labPlatformRouter.patch('/inquiries/:id'", inquiryStart);
    const inquiryRead = routes.slice(inquiryStart, inquiryEnd);
    expect(inquiryRead).toContain("!hasLabPermission(membership, 'lab.read')");

    const inquiryWriteEnd = routes.indexOf("labPlatformRouter.get('/direct-orders'", inquiryEnd);
    const inquiryWrite = routes.slice(inquiryEnd, inquiryWriteEnd);
    expect(inquiryWrite).toContain("!hasLabPermission(membership, 'lab.write')");

    const directOrderRead = routes.slice(
      routes.indexOf("labPlatformRouter.get('/direct-orders'"),
      routes.indexOf("labPlatformRouter.patch('/direct-orders/:id/status'"),
    );
    expect(directOrderRead).toContain("!hasLabPermission(membership, 'lab.read')");

    const directOrderWrite = routes.slice(
      routes.indexOf("labPlatformRouter.patch('/direct-orders/:id/status'"),
      routes.indexOf("labPlatformRouter.get('/orders'", routes.indexOf("labPlatformRouter.patch('/direct-orders/:id/status'")),
    );
    expect(directOrderWrite).toContain("!hasLabPermission(membership, 'lab.write')");
  });

  it('wires the finance tab to server-authoritative decimal-string payout requests', () => {
    expect(api).toContain("getLabPlatformFinance = () => request<LabPlatformFinance>('/finance')");
    expect(api).toContain("requestLabPlatformPayout = (amount: string, idempotencyKey: string = crypto.randomUUID())");
    expect(workspaceNavigation).toContain("item('finance', 'Счета и выплаты', '/diagnostics/lab?workspace=dental-lab&tab=finance', 'diagnostics')");
    expect(ui).toContain("effectiveTab === 'finance' && (!canReadFinance");
    expect(ui).toContain('function payoutAmountToMinor(value: string): bigint | null');
    expect(ui).toContain("BigInt(finance.data.availableBalanceMinor ?? '0')");
    expect(ui).not.toContain('Number(finance.data.availableBalanceMinor)');
  });
});
