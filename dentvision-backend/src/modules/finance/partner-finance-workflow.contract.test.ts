import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const financeRoutes = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/finance/finance.routes.ts'),
  'utf8',
);
const medicalLabRoutes = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/lab/medicalLab.routes.ts'),
  'utf8',
);
const dentalLabRoutes = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/lab/labPlatform.routes.ts'),
  'utf8',
);
const diagnosticsRoutes = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/diagnostics/diagnostics.routes.ts'),
  'utf8',
);

function between(source: string, startMarker: string, endMarker: string): string {
  const start = source.indexOf(startMarker);
  if (start < 0) throw new Error(`Missing route marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  if (end < 0) throw new Error(`Missing route end marker: ${endMarker}`);
  return source.slice(start, end);
}

describe('partner payout, cashier and reconciliation boundaries', () => {
  it('commits payout state, double-entry ledger and audit through one transaction callback', () => {
    const route = between(financeRoutes, "financeRouter.post('/payouts/:id/status'", '// ─── Platform operating expenses');
    expect(route).toContain("onTransition: (tx) => auditFromReq(req,");
    expect(route).toContain('}, tx)');
    expect(route).not.toContain('await auditFromReq(req');
    expect(route).toContain('transitionPayout(String(req.params.id)');
  });

  it('keeps payout approval and payment transitions inside platform finance authorization', () => {
    const list = between(financeRoutes, "financeRouter.get('/payouts'", "financeRouter.post('/payouts/:id/status'");
    const update = between(financeRoutes, "financeRouter.post('/payouts/:id/status'", '// ─── Platform operating expenses');
    expect(list).toContain("requirePermission('finance.manage')");
    expect(list).toContain('requirePlatformFinance(req, res)');
    expect(update).toContain("requirePermission('finance.manage')");
    expect(update).toContain('requirePlatformFinance(req, res)');
  });

  it('keeps medical-lab partner payout request and audit atomic, behind finance.manage', () => {
    const finance = between(medicalLabRoutes, "medicalLabLifecycleRouter.get('/finance'", "medicalLabLifecycleRouter.get('/orders'");
    const request = between(medicalLabRoutes, "medicalLabLifecycleRouter.post('/payouts'", "medicalLabLifecycleRouter.get('/orders'");
    expect(finance).toContain("requireMedicalLabCapability(req.user, 'finance.read')");
    expect(finance).toContain("requireMedicalLabCapability(req.user, 'finance.manage')");
    expect(request).toContain("requireMedicalLabCapability(req.user, 'finance.manage')");
    expect(request).toContain("requestPayout({ ownerType: 'PARTNER', ownerId: labId, amountMinor, idempotencyKey: req.get('Idempotency-Key') || undefined }, tx)");
    expect(request).toContain('writeAuditLog({');
    expect(request).toContain('}, tx)');
  });

  it('lets medical-lab billing.read users inspect direct-order payment status without granting write actions', () => {
    const detail = between(
      medicalLabRoutes,
      "medicalLabLifecycleRouter.get('/orders/:id'",
      "medicalLabLifecycleRouter.post('/orders/:id/specimens'",
    );
    expect(detail).toContain("capabilities.includes('finance.read')");
    expect(detail).not.toContain("capabilities.includes('finance.manage')\n      ?");
    expect(detail).toContain('amountMinor: currentPayment.amount.toString()');
  });

  it('keeps dental-lab payout requests and audit atomic, behind effective billing.manage', () => {
    const finance = between(dentalLabRoutes, "labPlatformRouter.get('/finance'", "labPlatformRouter.post('/payouts'");
    const request = between(dentalLabRoutes, "labPlatformRouter.post('/payouts'", "labPlatformRouter.get('/inquiries'");
    expect(finance).toContain("hasLabPermission(membership, 'billing.read')");
    expect(finance).toContain("hasLabPermission(membership, 'billing.manage')");
    expect(request).toContain("hasLabPermission(membership, 'billing.manage')");
    expect(request).toContain("requestPayout({ ownerType: 'PARTNER', ownerId: membership.labId, amountMinor, idempotencyKey: req.get('Idempotency-Key') || undefined }, tx)");
    expect(request).toContain('writeAuditLog({');
    expect(request).toContain('}, tx)');
  });

  it('passes a stable client idempotency key into diagnostic-center payout creation', () => {
    const request = between(
      diagnosticsRoutes,
      "diagnosticsRouter.post('/centers/:id/payouts'",
      "function parsePartnerFinanceDate",
    );
    expect(request).toContain("req.get('Idempotency-Key') || undefined");
    expect(request).toContain("requestPayout({ ownerType: 'PARTNER', ownerId: centerId, amountMinor, idempotencyKey:");
    expect(request).toContain("action: 'DIAGNOSTIC_CENTER_PAYOUT_REQUESTED'");
    expect(request).toContain('}, tx)');
  });

  it('limits cashier payment collection to the exact active owner context and records audit transactionally', () => {
    const route = between(diagnosticsRoutes, "diagnosticsRouter.post('/referrals/:id/mark-paid'", "diagnosticsRouter.");
    expect(route).toContain('isActiveClinicContext(req.user, clinicId)');
    expect(route).toContain("hasClinicScopedPermission(req.user, clinicId, 'billing.manage')");
    expect(route).toContain("canManagePartnerBilling(req.user)");
    expect(route).toContain('referralScope.centerId');
    expect(route).toContain('referralScope.labId');
    expect(route).toContain('paid: false');
    expect(route).toContain('}, tx)');
    expect(route).toContain("action: 'diagnostics.referral.mark_paid'");
  });

  it('requires effective billing.read for partner wallet lists and individual wallet reads', () => {
    const list = between(financeRoutes, "financeRouter.get('/wallets'", "financeRouter.get('/wallets/:ownerType/:ownerId'");
    const detail = between(financeRoutes, "financeRouter.get('/wallets/:ownerType/:ownerId'", "financeRouter.get('/transactions'");
    expect(list).toContain('hasActivePartnerWalletReadAccess(req.user)');
    expect(list).toContain('canReadPartnerWallet');
    expect(list).toContain('partnerOwnerId && canReadPartnerWallet');
    expect(detail).toContain("ownerType === 'PARTNER'");
    expect(detail).toContain('hasActivePartnerWalletReadAccess(req.user)');
    expect(detail).toContain('требует эффективного права billing.read');
    expect(financeRoutes).toContain('originalId: user.organizationOriginalId');
    expect(financeRoutes).toContain('hasPartnerFinanceReadPermission(user.id, user.organizationId)');
  });

  it('supports branch-scoped partner economics reconciliation with strict period and filter validation', () => {
    const route = between(
      financeRoutes,
      "financeRouter.get('/partner-economics/reconciliation'",
      "financeRouter.get('/partner-economics/transparency'",
    );
    expect(route).toContain('from >= to');
    expect(route).toContain("req.query.branchId");
    expect(route).toContain('branchId });');
    expect(route).toContain('reconcilePartnerEconomics({ from, to, vertical, partnerId, branchId })');
    expect(route).toContain('requirePlatformFinance(req, res)');
  });

  it('requires effective billing permissions for partner settlement reading and pay-link creation', () => {
    const list = between(diagnosticsRoutes, "diagnosticsRouter.get('/settlements'", "diagnosticsRouter.post('/settlements/:id/pay'");
    const request = between(diagnosticsRoutes, "diagnosticsRouter.post('/settlements/:id/pay'", "diagnosticsRouter.get('/stats'");
    expect(list).toContain('canReadPartnerSettlements(req.user)');
    expect(list).toContain('resolveActivePartnerSettlementScope(req.user)');
    expect(list).toContain('if (!activeScope && !isSuperadmin || !canReadSettlements)');
    expect(list).toContain('Partner users cannot widen their own scope with URL parameters');
    expect(request).toContain('canManagePartnerSettlement(req.user)');
    expect(request).toContain('settlementBelongsToActiveScope(activeScope, settlement)');
    expect(request).toContain('auditSettlementPaymentRequestOnce(req, settlement)');
    expect(diagnosticsRoutes).toContain('hasOrganizationFinanceRole');
  });

  it('restricts laboratory cashier collection to referrals linked to the active branch', () => {
    const route = between(
      diagnosticsRoutes,
      "diagnosticsRouter.post('/laboratories/:id/cashier/collect'",
      "diagnosticsRouter.delete('/referrals/:id'",
    );
    const helperStart = diagnosticsRoutes.indexOf('async function resolveLaboratoryCashierReferralIds');
    const helperEnd = diagnosticsRoutes.indexOf('async function canManagePartnerCatalog', helperStart);
    const helper = diagnosticsRoutes.slice(helperStart, helperEnd);
    expect(route).toContain('resolveLaboratoryCashierReferralIds(String(req.params.id), req.user)');
    expect(route).toContain("scopedReferralIds.includes(referralId)");
    expect(helper).toContain("definition.defaultScope === 'BRANCH'");
    expect(helper).toContain('activeBranchIds.has(branchId)');
    expect(helper).toContain('booking."branch_id" = ${branchId}');
    expect(helper).toContain('referral."labId" = ${labId}');
    expect(helper).toContain('return rows.map((row) => row.referralId)');
  });
});
