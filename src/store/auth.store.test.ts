import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/utils/api', () => ({
  login: vi.fn(),
  register: vi.fn(),
  getMe: vi.fn(),
  getMyContexts: vi.fn(),
  setTokens: vi.fn(),
  clearTokens: vi.fn(),
  invalidateWorkspaceSwitchRequests: vi.fn(),
  loadTokens: vi.fn(),
  switchClinic: vi.fn(),
  switchWorkspace: vi.fn(),
  setWorkspaceContext: vi.fn(),
  upsertUser: vi.fn(),
  forgotPassword: vi.fn(),
}))

import { canAcceptPayment, canManageClinicSettings, getRoleDisplayLabel, resolveRoleForAuthContext, resolveRoleInfoForAuthContext, useAuthStore, ORG_ROLES, PLATFORM_ROLES } from './auth.store'
import { useWorkspaceStore } from './workspace.store'
import * as api from '@/utils/api'

function accessTokenFor(claims: Record<string, unknown>): string {
  const payload = btoa(JSON.stringify(claims))
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
  return `header.${payload}.signature`
}

beforeEach(() => {
  vi.mocked(api.getMyContexts).mockResolvedValue({ contexts: [] } as any)
  useAuthStore.setState({
    user: null,
    token: null,
    refreshToken: null,
    clinic: null,
    clinics: [],
    activeMembership: null,
    activeClinic: null,
    workspaceContexts: [],
    activeWorkspace: null,
    permissions: [],
    pages: [],
    effectiveRole: null,
    loading: false,
    error: null,
  })
  vi.clearAllMocks()
})


describe('auth store - active workspace role resolution', () => {
  const student = { id: 'user-1', role: 'STUDENT' } as any;

  it.each([
    ['clinic.receptionist', 'receptionist', 'Регистратор'],
    ['clinic.accountant', 'accountant', 'Бухгалтер'],
    ['clinic.cashier', 'cashier', 'Кассир'],
  ])('uses %s from the selected workspace instead of the global platform role', (roleKey, expectedRole, label) => {
    const workspace = {
      id: 'clinic-workspace',
      scopeType: 'CLINIC',
      scopeId: 'clinic-1',
      organizationId: 'clinic-org',
      roleKey,
      roleLabel: label,
      name: 'Clinic One',
    } as any;

    expect(resolveRoleForAuthContext(null, student, workspace)).toBe(expectedRole);
    expect(resolveRoleInfoForAuthContext(null, student, workspace).label).toBe(label);
  });

  it('keeps receptionist access limited to intake, reminders, price list and referrals', () => {
    const expectedPages = ['schedule', 'patients', 'reminders', 'pricelist', 'diagnostics-referrals', 'profile'];
    const workspace = {
      id: 'clinic-workspace',
      scopeType: 'CLINIC',
      scopeId: 'clinic-1',
      organizationId: 'clinic-org',
      roleKey: 'clinic.receptionist',
      roleLabel: 'Регистратор',
      name: 'Clinic One',
    } as any;

    const resolved = resolveRoleInfoForAuthContext(null, student, workspace);
    expect(resolved.pages).toEqual(expectedPages);

    for (const role of ['reception', 'receptionist']) {
      expect(ORG_ROLES[role].pages).toEqual(expectedPages);
      expect(ORG_ROLES[role].pages).not.toContain('cashier');
      expect(ORG_ROLES[role].pages).not.toContain('visits');
      expect(ORG_ROLES[role].pages).not.toContain('medical-card');
      expect(ORG_ROLES[role].readOnly).toBe(true);
    }
  });

  it('keeps the accountant fallback scoped to financial pages and out of salary/admin surfaces', () => {
    const workspace = {
      id: 'clinic-workspace',
      scopeType: 'CLINIC',
      scopeId: 'clinic-1',
      organizationId: 'clinic-org',
      roleKey: 'clinic.accountant',
      roleLabel: 'Бухгалтер',
      name: 'Clinic One',
    } as any;
    const info = resolveRoleInfoForAuthContext(null, student, workspace);

    expect(info.pages).toEqual(expect.arrayContaining(['finance', 'analytics', 'bi', 'audit', 'pricelist']));
    expect(info.pages).not.toContain('cashier');
    expect(info.canSeeSalary).toBe(false);
    expect(info.canSeeAudit).toBe(true);
    expect(info.canManageClinicSettings).not.toBe(true);
  });

  it('prefers the active workspace role over a stale legacy ClinicMember role', () => {
    const workspace = {
      id: 'clinic-workspace',
      scopeType: 'CLINIC',
      scopeId: 'clinic-1',
      roleKey: 'clinic.cashier',
      roleLabel: 'Кассир',
    } as any;

    expect(resolveRoleForAuthContext({ id: 'legacy', clinicId: 'clinic-1', role: 'OWNER' } as any, student, workspace))
      .toBe('cashier');
    expect(resolveRoleInfoForAuthContext({ id: 'legacy', clinicId: 'clinic-1', role: 'OWNER' } as any, student, workspace).pages)
      .toEqual(['cashier', 'profile']);
  });

  it('fails closed for an unrecognized scoped role instead of inheriting the global admin/student menu', () => {
    const workspace = {
      id: 'clinic-workspace',
      scopeType: 'CLINIC',
      scopeId: 'clinic-1',
      roleKey: 'clinic.unknown_role',
      roleLabel: 'Сотрудник',
    } as any;

    expect(resolveRoleInfoForAuthContext(null, student, workspace)).toMatchObject({
      label: 'Сотрудник',
      pages: [],
    });
  });

  it('keeps clinic cashiers able to accept payments without granting clinic settings administration', () => {
    expect(canAcceptPayment('cashier')).toBe(true);
    expect(canManageClinicSettings('cashier')).toBe(false);
  });
});

describe('auth store - clinics', () => {
  it('stores memberships on login', async () => {
    vi.mocked(api.login).mockResolvedValue({
      user: { id: '1', name: 'Doc' },
      tokens: { accessToken: accessTokenFor({ clinicId: 'c1', organizationId: 'clinic-org', organizationType: 'CLINIC' }), refreshToken: 'rt' },
      memberships: [
        { clinicId: 'c1', role: 'doctor' },
        { clinicId: 'c2', role: 'assistant' },
      ],
      activeMembership: { clinicId: 'c1', role: 'doctor' },
    } as any)
    await useAuthStore.getState().login('doc', 'pass')
    expect(useAuthStore.getState().clinics).toHaveLength(2)
  })
})

describe('auth store - permissions', () => {
  it('stores server permissions on login', async () => {
    vi.mocked(api.login).mockResolvedValue({
      user: { id: '1', name: 'Doc' },
      tokens: { accessToken: 'at', refreshToken: 'rt' },
      memberships: [{ clinicId: 'c1', role: 'doctor' }],
      activeMembership: { clinicId: 'c1', role: 'doctor' },
      permissions: ['patient.read', 'appointment.write'],
    } as any)
    await useAuthStore.getState().login('doc', 'pass')
    expect(useAuthStore.getState().permissions).toEqual(['patient.read', 'appointment.write'])
  })

  it('defaults permissions to [] on older login contract', async () => {
    vi.mocked(api.login).mockResolvedValue({
      user: { id: '1', name: 'Doc' },
      tokens: { accessToken: 'at', refreshToken: 'rt' },
      memberships: [{ clinicId: 'c1', role: 'doctor' }],
      activeMembership: { clinicId: 'c1', role: 'doctor' },
    } as any)
    await useAuthStore.getState().login('doc', 'pass')
    expect(useAuthStore.getState().permissions).toEqual([])
  })

  it('clears permissions on logout', async () => {
    useAuthStore.setState({ permissions: ['patient.read'] })
    useAuthStore.getState().logout()
    expect(useAuthStore.getState().permissions).toEqual([])
  })
})

describe('auth store - register', () => {
  it('sets user on success', async () => {
    vi.mocked(api.register).mockResolvedValue({
      user: { id: '2', name: 'New' },
      tokens: { accessToken: 'at2', refreshToken: 'rt2' },
      memberships: [],
    } as any)
    const result = await useAuthStore.getState().register({ login: 'new', password: 'pass' })
    expect(result).toBe(true)
    expect(useAuthStore.getState().user?.name).toBe('New')
  })

  it('sets error on failure', async () => {
    vi.mocked(api.register).mockRejectedValue(new Error('Duplicate'))
    const result = await useAuthStore.getState().register({ login: 'dup', password: 'pass' })
    expect(result).toBe(false)
    expect(useAuthStore.getState().error).toBe('Duplicate')
  })
})

describe('auth store - staff', () => {
  it('addStaffMember returns false when missing fields', async () => {
    const result = await useAuthStore.getState().addStaffMember({})
    expect(result).toBe(false)
  })
})

describe('ORG_ROLES', () => {
  it('has all required roles', () => {
    const expected = ['owner', 'director', 'admin', 'doctor', 'assistant', 'reception', 'receptionist', 'cashier', 'accountant', 'laboratory', 'manager', 'intern']
    expected.forEach(r => expect(ORG_ROLES[r]).toBeDefined())
    expect(ORG_ROLES.cashier.pages).toEqual(['cashier', 'profile'])
    expect(ORG_ROLES.cashier.canManageFinance).toBe(false)
    expect(ORG_ROLES.admin.canManageClinicSettings).toBe(true)
    expect(ORG_ROLES.admin.pages).toContain('finance')
    expect(ORG_ROLES.admin.pages).toContain('clinic-settings')
  })

  it('owner has canSeeSuperAdmin', () => {
    expect(ORG_ROLES.owner.canSeeSuperAdmin).toBe(true)
  })

  it('doctor has ownDataOnly', () => {
    expect(ORG_ROLES.doctor.ownDataOnly).toBe(true)
  })

  it('reception is readOnly', () => {
    expect(ORG_ROLES.reception.readOnly).toBe(true)
  })

  it('all roles have pages array', () => {
    Object.values(ORG_ROLES).forEach(role => {
      expect(Array.isArray(role.pages)).toBe(true)
      expect(role.pages.length).toBeGreaterThan(0)
    })
  })
})

describe('auth store - clinic settings visibility', () => {
  it('OWNER membership exposes clinic-settings after login', async () => {
    vi.mocked(api.login).mockResolvedValue({
      user: { id: '1', name: 'Owner', role: 'OWNER', email: 'owner@dentvision.kz' },
      tokens: { accessToken: 'at', refreshToken: 'rt' },
      memberships: [
        {
          id: 'm1',
          clinicId: 'c1',
          role: 'OWNER',
          clinic: { id: 'c1', name: 'Demo' },
        },
      ],
      activeMembership: {
        id: 'm1',
        clinicId: 'c1',
        role: 'OWNER',
        clinic: { id: 'c1', name: 'Demo' },
      },
    } as any)
    vi.mocked(api.getMyContexts).mockResolvedValue({
      contexts: [{
        id: 'clinic-workspace',
        scopeType: 'CLINIC',
        scopeId: 'c1',
        organizationId: 'clinic-org',
        name: 'Demo',
        roleKey: 'owner',
        roleLabel: 'Владелец',
      }],
    } as any)

    await useAuthStore.getState().login('owner@dentvision.kz', 'Demo1234!')
    const state = useAuthStore.getState()
    expect(state.activeMembership?.role).toBe('owner')
    expect(state.can('canManageClinicSettings')).toBe(true)
  })

  it('clears the organization and scoped permissions when switching to the global workspace', async () => {
    const clinicWorkspace = {
      id: 'clinic-workspace',
      scopeType: 'CLINIC',
      scopeId: 'c1',
      organizationId: 'clinic-org',
      name: 'Demo',
      roleKey: 'owner',
    } as any
    const previousToken = accessTokenFor({
      clinicId: 'c1',
      organizationId: 'clinic-org',
      organizationType: 'CLINIC',
    })
    useAuthStore.setState({
      user: { id: 'person-1', role: 'OWNER', platformRole: 'STUDENT' } as any,
      token: previousToken,
      refreshToken: 'clinic-refresh',
      workspaceContexts: [clinicWorkspace],
      activeWorkspace: clinicWorkspace,
      clinics: [{
        id: 'm1', clinicId: 'c1', role: 'owner', status: 'active',
        joinedAt: new Date().toISOString(), clinic: { id: 'c1', name: 'Demo' } as any,
      }],
      activeMembership: {
        id: 'm1', clinicId: 'c1', role: 'owner', status: 'active',
        joinedAt: new Date().toISOString(), clinic: { id: 'c1', name: 'Demo' } as any,
      } as any,
      clinic: { id: 'c1', name: 'Demo' } as any,
      activeClinic: { id: 'c1', name: 'Demo' } as any,
      permissions: ['patients.read', 'billing.manage'],
      pages: ['patients', 'finance', 'cashier'],
      effectiveRole: 'owner',
      capabilities: { canManageClinicSettings: true } as any,
    })
    const globalToken = accessTokenFor({ sub: 'person-1', role: 'STUDENT' })
    vi.mocked(api.switchClinic).mockResolvedValue({
      accessToken: globalToken,
      refreshToken: 'global-refresh',
      permissions: ['shop.read', 'academy.read'],
      pages: ['shop', 'school', 'profile'],
      effectiveRole: 'STUDENT',
      capabilities: {},
    } as any)

    await useAuthStore.getState().switchClinic(null)

    const state = useAuthStore.getState()
    expect(state.token).toBe(globalToken)
    expect(state.activeWorkspace).toBeNull()
    expect(state.activeMembership).toBeNull()
    expect(state.clinic).toBeNull()
    expect(state.activeClinic).toBeNull()
    expect(state.permissions).toEqual(['shop.read', 'academy.read'])
    expect(state.pages).toEqual(['shop', 'school', 'profile'])
    expect(state.effectiveRole).toBe('STUDENT')
    expect(useWorkspaceStore.getState().activeWorkspace).toBeNull()
    expect(api.setWorkspaceContext).toHaveBeenCalledWith(null)
  })

  it('rejects a global switch when the server returns an organization-bound token', async () => {
    const previousToken = accessTokenFor({ sub: 'person-1' })
    useAuthStore.setState({
      token: previousToken,
      refreshToken: 'previous-refresh',
      activeWorkspace: null,
      workspaceContexts: [{
        id: 'clinic-workspace', scopeType: 'CLINIC', scopeId: 'c1',
        organizationId: 'clinic-org', name: 'Demo', roleKey: 'owner',
      }] as any,
    })
    vi.mocked(api.switchClinic).mockResolvedValue({
      accessToken: accessTokenFor({
        clinicId: 'c1',
        organizationId: 'clinic-org',
        organizationType: 'CLINIC',
      }),
      refreshToken: 'unexpected-refresh',
    } as any)

    await expect(useAuthStore.getState().switchClinic(null))
      .rejects.toThrow('Сервер не очистил активный контекст организации')

    expect(api.setTokens).not.toHaveBeenCalled()
    expect(useAuthStore.getState().token).toBe(previousToken)
    expect(useAuthStore.getState().activeWorkspace).toBeNull()
  })

  it('switchClinic without activeMembership in response keeps clinic role', async () => {
    useAuthStore.setState({
      user: { id: '1', name: 'Owner', role: 'owner' } as any,
      clinics: [
        {
          id: 'm1',
          clinicId: 'c1',
          role: 'owner',
          status: 'active',
          joinedAt: new Date().toISOString(),
          clinic: { id: 'c1', name: 'Demo' } as any,
        },
      ],
      activeMembership: {
        id: 'm1',
        clinicId: 'c1',
        role: 'owner',
        status: 'active',
        joinedAt: new Date().toISOString(),
        clinic: { id: 'c1', name: 'Demo' } as any,
      },
      workspaceContexts: [{
        id: 'clinic-workspace',
        scopeType: 'CLINIC',
        scopeId: 'c1',
        organizationId: 'clinic-org',
        name: 'Demo',
        roleKey: 'owner',
        roleLabel: 'Владелец',
      }] as any,
      activeWorkspace: null,
      clinic: { id: 'c1', name: 'Demo' } as any,
    })

    vi.mocked(api.switchClinic).mockResolvedValue({
      accessToken: accessTokenFor({ clinicId: 'c1', organizationId: 'clinic-org', organizationType: 'CLINIC' }),
      refreshToken: 'rt2',
      // legacy: no activeMembership
    } as any)

    await useAuthStore.getState().switchClinic('c1')
    const state = useAuthStore.getState()
    expect(state.activeMembership?.clinicId).toBe('c1')
    expect(state.activeMembership?.role).toBe('owner')
    expect(state.can('canManageClinicSettings')).toBe(true)
  })

  it('user.role OWNER without membership still gets clinic-settings ACL', () => {
    useAuthStore.setState({
      user: { id: '1', name: 'Owner', role: 'owner', platformRole: 'owner' } as any,
      activeMembership: null,
      clinics: [],
    })
    expect(useAuthStore.getState().can('canManageClinicSettings')).toBe(true)
  })
})

describe('PLATFORM_ROLES', () => {
  it('has superadmin, support, user, verified', () => {
    expect(PLATFORM_ROLES.superadmin).toBeDefined()
    expect(PLATFORM_ROLES.support).toBeDefined()
    expect(PLATFORM_ROLES.user).toBeDefined()
    expect(PLATFORM_ROLES.verified).toBeDefined()
  })

  it('platform owner has a separate governance identity without clinic or raw-data capabilities', () => {
    expect(PLATFORM_ROLES.platform_owner.label).toBe('Владелец платформы')
    expect(PLATFORM_ROLES.platform_owner.canSeeSuperAdmin).toBe(true)
    expect(PLATFORM_ROLES.platform_owner.pages).toContain('admin')
    expect(PLATFORM_ROLES.platform_owner.pages).toContain('bi')
    expect(PLATFORM_ROLES.platform_owner.canManageClinicSettings).toBe(false)
    expect(PLATFORM_ROLES.platform_owner.canManageFinance).toBe(false)
    expect(PLATFORM_ROLES.platform_owner.canBackup).toBe(false)
    for (const page of ['patients', 'medical-card', 'visits', 'finance', 'platform-finance', 'backup', 'support', 'ai-governance', 'diagnostics']) {
      expect(PLATFORM_ROLES.platform_owner.pages).not.toContain(page)
    }
  })

  it('superadmin canSeeSuperAdmin', () => {
    expect(PLATFORM_ROLES.superadmin.canSeeSuperAdmin).toBe(true)
  })

  it('support is limited to personal settings and the help center', () => {
    expect(PLATFORM_ROLES.support.pages).toEqual(['help', 'settings', 'profile', 'notifications'])
    for (const page of ['analytics', 'bi', 'admin', 'platform-finance', 'patients', 'finance']) {
      expect(PLATFORM_ROLES.support.pages).not.toContain(page)
    }
  })
})


describe('canonical clinic role display labels', () => {
  it('resolves dotted and plain receptionist/accountant role keys', () => {
    expect(getRoleDisplayLabel('clinic.receptionist')).toBe('Регистратор')
    expect(getRoleDisplayLabel('receptionist')).toBe('Регистратор')
    expect(getRoleDisplayLabel('clinic.accountant')).toBe('Бухгалтер')
    expect(getRoleDisplayLabel('accountant')).toBe('Бухгалтер')
  })

  it('uses the first canonical clinic role in a compound role context', () => {
    expect(getRoleDisplayLabel('clinic.owner,clinic.doctor')).toBe('Владелец')
  })
})

describe('legacy and scoped role display labels', () => {
  it.each([
    ['cashier', 'Кассир'],
    ['nurse', 'Ассистент / медсестра'],
    ['intern', 'Стажёр'],
    ['laboratory_technician', 'Лаборант'],
    ['laboratory_manager', 'Управляющий лаборатории'],
    ['lab_diagnostic', 'Диагностическая лаборатория'],
    ['developer', 'Разработчик'],
    ['platform_admin', 'Платформа'],
    ['patient', 'Пациент'],
    ['org_owner', 'Владелец'],
    ['org_admin', 'Администратор'],
    ['supplier_rep', 'Представитель поставщика'],
    ['seller', 'Продавец'],
    ['supplier', 'Поставщик'],
    ['lecturer', 'Лектор'],
    ['member', 'Участник'],
    ['operator', 'Оператор'],
    ['lab', 'Лаборант'],
  ])('labels %s as %s', (role, label) => {
    expect(getRoleDisplayLabel(role)).toBe(label)
  })
})
