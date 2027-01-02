import type { Prisma, PrismaClient } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  runTenantScopedTransaction,
  setLocalTenantRlsContext,
  tenantRlsContextFromAuthUser,
  type TenantRlsContext,
} from './tenantRlsContext.js';
import type { AuthUser } from '../types/index.js';

function authUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: 'user-1',
    email: 'user@test.local',
    firstName: 'Test',
    lastName: 'User',
    role: 'DOCTOR',
    organizationId: 'organization-1',
    organizationOriginalId: 'clinic-1',
    organizationType: 'CLINIC',
    clinicId: 'clinic-1',
    branchIds: ['branch-a', 'branch-b'],
    branchId: 'branch-a',
    assignedBranchId: 'branch-a',
    ...overrides,
  };
}

describe('tenant RLS context mapping', () => {
  it('maps only the server-resolved organization and authorized branch scope', () => {
    const context = tenantRlsContextFromAuthUser(authUser());

    expect(context).toEqual({
      actorUserId: 'user-1',
      organizationId: 'organization-1',
      organizationOriginalId: 'clinic-1',
      organizationType: 'CLINIC',
      clinicId: 'clinic-1',
      supplierId: undefined,
      branchId: 'branch-a',
      branchIds: ['branch-a', 'branch-b'],
    });
    expect(context).not.toHaveProperty('role');
    expect(context).not.toHaveProperty('lecturerId');
  });

  it('derives a supplier source id from the verified organization, not the legacy supplier claim', () => {
    const context = tenantRlsContextFromAuthUser(authUser({
      role: 'STUDENT',
      organizationId: 'supplier-organization',
      organizationOriginalId: 'supplier-42',
      organizationType: 'SUPPLIER_COMPANY',
      clinicId: undefined,
      supplierId: 'stale-legacy-supplier-claim',
      branchIds: [],
      branchId: undefined,
      assignedBranchId: undefined,
    }));

    expect(context.supplierId).toBe('supplier-42');
    expect(context.organizationId).toBe('supplier-organization');
    expect(context).not.toHaveProperty('role');
  });

  it('rejects tenantless legacy supplier and lecturer claims', () => {
    expect(() => tenantRlsContextFromAuthUser(authUser({
      organizationId: undefined,
      organizationOriginalId: undefined,
      organizationType: 'SUPPLIER',
      clinicId: undefined,
      supplierId: 'supplier-1',
    }))).toThrow(/organizationId/);

    expect(() => tenantRlsContextFromAuthUser(authUser({
      organizationId: undefined,
      organizationOriginalId: undefined,
      organizationType: 'ACADEMY',
      clinicId: undefined,
      lecturerId: 'lecturer-1',
    }))).toThrow(/organizationId/);
  });

  it('rejects Platform Owner and guest requests instead of creating a tenant bypass', () => {
    expect(() => tenantRlsContextFromAuthUser(authUser({ role: 'PLATFORM_OWNER' }))).toThrow(/global execution path/);
    expect(() => tenantRlsContextFromAuthUser(authUser({ isGuest: true }))).toThrow(/Guest requests/);
  });

  it('fails closed when the organization identity is absent or malformed', () => {
    expect(() => tenantRlsContextFromAuthUser(authUser({ organizationId: undefined }))).toThrow(/organizationId/);
    expect(() => tenantRlsContextFromAuthUser(authUser({ organizationId: ' organization-1' }))).toThrow(/malformed/);
    expect(() => tenantRlsContextFromAuthUser(authUser({ id: 'user-1\n' }))).toThrow(/malformed/);
  });

  it('deduplicates authorized branches and rejects an unassigned selected branch', () => {
    const context = tenantRlsContextFromAuthUser(authUser({
      branchIds: ['branch-b', 'branch-a', 'branch-b'],
      branchId: 'branch-b',
      assignedBranchId: 'branch-b',
    }));
    expect(context.branchIds).toEqual(['branch-a', 'branch-b']);

    expect(() => tenantRlsContextFromAuthUser(authUser({
      branchIds: ['branch-a'],
      branchId: 'branch-outside',
      assignedBranchId: 'branch-outside',
    }))).toThrow(/authorized branchIds/);
  });

  it('rejects conflicting branch hints and malformed branch collections', () => {
    expect(() => tenantRlsContextFromAuthUser(authUser({
      branchId: 'branch-a',
      assignedBranchId: 'branch-b',
    }))).toThrow(/conflicts/);

    expect(() => tenantRlsContextFromAuthUser(authUser({
      branchIds: 'branch-a' as unknown as string[],
    }))).toThrow(/must be an array/);
  });
});

describe('transaction-local tenant GUC installation', () => {
  let captured: { strings: string[]; values: unknown[] } | undefined;
  let transaction: Prisma.TransactionClient;

  beforeEach(() => {
    captured = undefined;
    const fake = {
      $queryRaw: (strings: TemplateStringsArray, ...values: unknown[]) => {
        captured = { strings: Array.from(strings), values };
        return Promise.resolve([]);
      },
    };
    transaction = fake as unknown as Prisma.TransactionClient;
  });

  it('sets all scope values through one parameterized transaction-local statement', async () => {
    const context: TenantRlsContext = tenantRlsContextFromAuthUser(authUser());
    await setLocalTenantRlsContext(transaction, context);

    expect(captured).toBeDefined();
    const sql = captured?.strings.join('?') || '';
    expect((sql.match(/set_config\(/g) || []).length).toBe(8);
    expect(sql).toContain("set_config('app.actor_user_id', ?");
    expect(sql).toContain("set_config('app.organization_id', ?");
    expect(sql).toContain("set_config('app.organization_original_id', ?");
    expect(sql).toContain("set_config('app.organization_type', ?");
    expect(sql).toContain("set_config('app.clinic_id', ?");
    expect(sql).toContain("set_config('app.supplier_id', ?");
    expect(sql).toContain("set_config('app.branch_id', ?");
    expect(sql).toContain("set_config('app.branch_ids', ?");
    expect(sql).not.toContain('app.role');
    expect(sql).toMatch(/, true\)/);
    expect(captured?.values).toEqual([
      'user-1',
      'organization-1',
      'clinic-1',
      'CLINIC',
      'clinic-1',
      '',
      'branch-a',
      '["branch-a","branch-b"]',
    ]);
  });

  it('rejects forged context objects passed to an existing transaction', async () => {
    const trusted = tenantRlsContextFromAuthUser(authUser());
    const forged = { ...trusted } as TenantRlsContext;
    await expect(setLocalTenantRlsContext(transaction, forged))
      .rejects.toThrow(/must be created by tenantRlsContextFromAuthUser/);
    expect(captured).toBeUndefined();
  });

  it('starts one transaction, installs context before callback, and returns the callback result', async () => {
    const contextUser = authUser();
    const queryRaw = vi.fn().mockResolvedValue([]);
    const fakeTransaction = { $queryRaw: queryRaw } as unknown as Prisma.TransactionClient;
    const transactionRunner = vi.fn(async (callback: (tx: Prisma.TransactionClient) => Promise<unknown>) => callback(fakeTransaction));
    const client = { $transaction: transactionRunner } as unknown as PrismaClient;
    const work = vi.fn(async (tx: Prisma.TransactionClient) => {
      expect(tx).toBe(fakeTransaction);
      expect(queryRaw).toHaveBeenCalledTimes(1);
      return 'transaction-result';
    });

    const result = await runTenantScopedTransaction(client, contextUser, work);

    expect(transactionRunner).toHaveBeenCalledTimes(1);
    expect(work).toHaveBeenCalledTimes(1);
    expect(result).toBe('transaction-result');
  });

  it('does not run tenant work when the server context is invalid', async () => {
    const transactionRunner = vi.fn();
    const client = { $transaction: transactionRunner } as unknown as PrismaClient;
    const work = vi.fn();

    await expect(runTenantScopedTransaction(client, authUser({ organizationId: undefined }), work))
      .rejects.toThrow(/organizationId/);
    expect(transactionRunner).not.toHaveBeenCalled();
    expect(work).not.toHaveBeenCalled();
  });
});
