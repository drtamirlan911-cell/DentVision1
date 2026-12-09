import { describe, expect, it } from 'vitest';
import { resolveSupplierWorkspaceRoleGuide } from './supplierWorkspaceRoleGuide';

describe('supplier workspace role guidance', () => {
  it('gives the owner organization-wide tasks and team management guidance', () => {
    const guide = resolveSupplierWorkspaceRoleGuide('owner');
    expect(guide.roleLabel).toBe('Владелец поставщика');
    expect(guide.description).toContain('Управление сотрудниками');
    expect(guide.steps.join(' ')).toContain('выплат');
  });

  it('gives the manager operational actions but not owner-only team management', () => {
    const guide = resolveSupplierWorkspaceRoleGuide('manager');
    expect(guide.roleLabel).toBe('Управляющий поставщика');
    expect(guide.steps.join(' ')).toContain('оформите отгрузку');
    expect(guide.description).toContain('может владелец');
  });

  it('does not promise sellers write, shipping, returns or payout actions they cannot perform', () => {
    const guide = resolveSupplierWorkspaceRoleGuide('seller');
    expect(guide.roleLabel).toBe('Продавец поставщика');
    expect(guide.description).toContain('позволяет просматривать');
    expect(guide.description).toContain('выполняет управляющий или владелец');
    expect(guide.steps.join(' ')).not.toContain('оформите отгрузку');
    expect(guide.steps.join(' ')).not.toContain('обновите статус');
  });

  it('uses a safe read-and-escalate guide for unknown supplier roles', () => {
    const guide = resolveSupplierWorkspaceRoleGuide('unknown-role');
    expect(guide.roleLabel).toBe('Сотрудник поставщика');
    expect(guide.description).toContain('обратитесь к владельцу или управляющему');
  });
});
