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

import { useAuthStore } from './auth.store'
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

describe('auth store - initial state', () => {
  it('has correct defaults', () => {
    const state = useAuthStore.getState()
    expect(state.user).toBeNull()
    expect(state.loading).toBe(false)
    expect(state.error).toBeNull()
    expect(state.clinics).toEqual([])
  })
})

describe('auth store - restore global workspace', () => {
  it('does not auto-select a clinic while restoring an explicitly global session', async () => {
    const clinic = {
      id: 'clinic-workspace',
      scopeType: 'CLINIC',
      scopeId: 'clinic-1',
      organizationId: 'clinic-org',
      name: 'Clinic One',
      roleKey: 'owner',
    }
    const globalToken = accessTokenFor({
      sub: 'person-1',
      role: 'STUDENT',
      globalContext: true,
    })
    vi.mocked(api.loadTokens).mockReturnValue({
      accessToken: globalToken,
      refreshToken: 'global-refresh',
    } as any)
    vi.mocked(api.getMe).mockResolvedValue({
      user: { id: 'person-1', role: 'STUDENT' },
      memberships: [{
        id: 'membership-1',
        clinicId: 'clinic-1',
        role: 'OWNER',
        clinic: { id: 'clinic-1', name: 'Clinic One' },
      }],
      activeMembership: {
        id: 'membership-1',
        clinicId: 'clinic-1',
        role: 'OWNER',
        clinic: { id: 'clinic-1', name: 'Clinic One' },
      },
      permissions: ['shop.read', 'academy.read'],
      pages: ['shop', 'school', 'profile'],
      effectiveRole: 'STUDENT',
      capabilities: {},
    } as any)
    vi.mocked(api.getMyContexts).mockResolvedValue({ contexts: [clinic] } as any)

    await useAuthStore.getState().restoreSession()

    const state = useAuthStore.getState()
    expect(api.switchClinic).not.toHaveBeenCalled()
    expect(state.activeWorkspace).toBeNull()
    expect(state.activeMembership).toBeNull()
    expect(state.clinic).toBeNull()
    expect(state.permissions).toEqual(['shop.read', 'academy.read'])
    expect(state.pages).toEqual(['shop', 'school', 'profile'])
    expect(state.effectiveRole).toBe('STUDENT')
    expect(api.setWorkspaceContext).toHaveBeenCalledWith(null)
  })

  it('clears stale API workspace state when session restoration cannot hydrate', async () => {
    useAuthStore.setState({
      user: { id: 'person-1', role: 'OWNER' } as any,
      token: accessTokenFor({ clinicId: 'clinic-1', organizationId: 'clinic-org', organizationType: 'CLINIC' }),
      activeWorkspace: {
        id: 'clinic-workspace',
        scopeType: 'CLINIC',
        scopeId: 'clinic-1',
        organizationId: 'clinic-org',
        name: 'Clinic One',
        roleKey: 'owner',
      } as any,
      workspaceContexts: [{
        id: 'clinic-workspace',
        scopeType: 'CLINIC',
        scopeId: 'clinic-1',
        organizationId: 'clinic-org',
        name: 'Clinic One',
        roleKey: 'owner',
      }] as any,
      permissions: ['patients.read', 'billing.manage'],
      pages: ['patients', 'finance'],
      effectiveRole: 'owner',
      capabilities: { canManageClinicSettings: true } as any,
    })
    vi.mocked(api.loadTokens).mockReturnValue({
      accessToken: accessTokenFor({ clinicId: 'clinic-1', organizationId: 'clinic-org', organizationType: 'CLINIC' }),
      refreshToken: null,
    } as any)
    vi.mocked(api.getMe).mockRejectedValue(new Error('backend unavailable'))

    await useAuthStore.getState().restoreSession()

    const state = useAuthStore.getState()
    expect(state.user).toBeNull()
    expect(state.activeWorkspace).toBeNull()
    expect(state.workspaceContexts).toEqual([])
    expect(state.permissions).toEqual([])
    expect(state.pages).toEqual([])
    expect(state.effectiveRole).toBeNull()
    expect(state.capabilities?.canManageClinicSettings).toBe(false)
    expect(api.clearTokens).toHaveBeenCalled()
    expect(api.setWorkspaceContext).toHaveBeenCalledWith(null)
  })
})

describe('auth store - login', () => {
  it('keeps an explicitly global session global even when clinic memberships exist', async () => {
    const clinic = {
      id: 'clinic-workspace',
      scopeType: 'CLINIC',
      scopeId: 'clinic-1',
      organizationId: 'clinic-org',
      name: 'Clinic One',
      roleKey: 'owner',
    }
    vi.mocked(api.login).mockResolvedValue({
      user: { id: 'person-1', role: 'STUDENT' },
      tokens: {
        accessToken: accessTokenFor({ sub: 'person-1', role: 'STUDENT', globalContext: true }),
        refreshToken: 'global-refresh',
      },
      memberships: [{ clinicId: 'clinic-1', role: 'OWNER' }],
      activeMembership: { clinicId: 'clinic-1', role: 'OWNER' },
      permissions: ['shop.read', 'academy.read'],
      pages: ['shop', 'school', 'profile'],
      effectiveRole: 'STUDENT',
    } as any)
    vi.mocked(api.getMyContexts).mockResolvedValue({ contexts: [clinic] } as any)

    await useAuthStore.getState().login('person', 'pass')

    const state = useAuthStore.getState()
    expect(state.activeWorkspace).toBeNull()
    expect(state.activeMembership).toBeNull()
    expect(state.clinic).toBeNull()
    expect(state.permissions).toEqual(['shop.read', 'academy.read'])
    expect(state.pages).toEqual(['shop', 'school', 'profile'])
    expect(state.effectiveRole).toBe('STUDENT')
    expect(api.setWorkspaceContext).toHaveBeenCalledWith(null)
  })

  it('does not fall back to a clinic membership when partner token organization claims conflict', async () => {
    const clinic = {
      id: 'clinic-workspace', scopeType: 'CLINIC', scopeId: 'clinic-1',
      organizationId: 'clinic-org', name: 'Clinic One', roleKey: 'owner',
    }
    const supplier = {
      id: 'supplier-workspace', scopeType: 'SUPPLIER', scopeId: 'supplier-1',
      organizationId: 'supplier-org', name: 'Supplier One', roleKey: 'supplier_owner',
    }
    vi.mocked(api.login).mockResolvedValue({
      user: { id: 'person-1', role: 'STUDENT' },
      tokens: {
        accessToken: accessTokenFor({
          supplierId: 'supplier-1',
          organizationId: 'wrong-org',
          organizationType: 'SUPPLIER',
        }),
        refreshToken: 'refresh',
      },
      memberships: [{ clinicId: 'clinic-1', role: 'OWNER' }],
      activeMembership: { clinicId: 'clinic-1', role: 'OWNER' },
      permissions: ['patients.read', 'billing.manage'],
      pages: ['patients', 'finance', 'cashier'],
      effectiveRole: 'owner',
    } as any)
    vi.mocked(api.getMyContexts).mockResolvedValue({ contexts: [clinic, supplier] } as any)

    await useAuthStore.getState().login('person', 'pass')

    const state = useAuthStore.getState()
    expect(state.activeWorkspace).toBeNull()
    expect(state.activeMembership).toBeNull()
    expect(state.clinic).toBeNull()
    expect(state.pages).toEqual([])
    expect(state.permissions).toEqual([])
    expect(state.effectiveRole).toBeNull()
  })

  it('resolves a lecturer workspace inside its canonical academy organization', async () => {
    const lecturerWorkspace = {
      id: 'LECTURER:lecturer-1',
      scopeType: 'LECTURER',
      scopeId: 'lecturer-1',
      organizationId: 'academy-org',
      name: 'DentVision Academy',
      roleKey: 'lecturer',
      roleLabel: 'Лектор',
    }
    vi.mocked(api.login).mockResolvedValue({
      user: { id: 'lecturer-user', role: 'STUDENT' },
      tokens: {
        accessToken: accessTokenFor({
          lecturerId: 'lecturer-1',
          organizationId: 'academy-org',
          organizationOriginalId: 'academy-1',
          organizationType: 'ACADEMY',
          personType: 'LECTURER',
        }),
        refreshToken: 'lecturer-refresh',
      },
      memberships: [],
      permissions: ['academy.read'],
      pages: ['school', 'profile'],
      effectiveRole: 'lecturer',
    } as any)
    vi.mocked(api.getMyContexts).mockResolvedValue({ contexts: [lecturerWorkspace] } as any)

    await useAuthStore.getState().login('lecturer', 'pass')

    expect(useAuthStore.getState().activeWorkspace).toMatchObject({
      id: 'LECTURER:lecturer-1',
      scopeType: 'LECTURER',
      scopeId: 'lecturer-1',
      organizationId: 'academy-org',
      roleKey: 'lecturer',
    })
    expect(useAuthStore.getState().activeMembership).toBeNull()
    expect(useAuthStore.getState().clinic).toBeNull()
  })

  it('sets user on success', async () => {
    vi.mocked(api.login).mockResolvedValue({
      user: { id: '1', name: 'Doctor' },
      tokens: { accessToken: 'at', refreshToken: 'rt' },
      memberships: [{ clinicId: 'c1', role: 'doctor' }],
      activeMembership: { clinicId: 'c1', role: 'doctor' },
    } as any)

    const result = await useAuthStore.getState().login('doc', 'pass')
    expect(result).toBe(true)
    expect(useAuthStore.getState().user?.name).toBe('Doctor')
    expect(useAuthStore.getState().token).toBe('at')
  })

  it('sets error on failure', async () => {
    vi.mocked(api.login).mockRejectedValue(new Error('Invalid'))
    const result = await useAuthStore.getState().login('bad', 'pass')
    expect(result).toBe(false)
    expect(useAuthStore.getState().error).toBe('Invalid')
    expect(useAuthStore.getState().user).toBeNull()
  })

  it('sets loading during login', async () => {
    let resolveLogin: any
    vi.mocked(api.login).mockImplementation(() => new Promise(r => { resolveLogin = r }))
    const loginPromise = useAuthStore.getState().login('doc', 'pass')
    expect(useAuthStore.getState().loading).toBe(true)
    resolveLogin({ user: { id: '1' }, tokens: { accessToken: 'at', refreshToken: 'rt' } })
    await loginPromise
    expect(useAuthStore.getState().loading).toBe(false)
  })
})

describe('auth store - logout', () => {
  it('clears all state and tokens', () => {
    useAuthStore.setState({ user: { id: '1', name: 'Test' } as any, token: 'abc' })
    useAuthStore.getState().logout()
    const state = useAuthStore.getState()
    expect(state.user).toBeNull()
    expect(state.token).toBeNull()
    expect(state.clinic).toBeNull()
    expect(state.activeWorkspace).toBeNull()
    expect(state.workspaceContexts).toEqual([])
    expect(api.clearTokens).toHaveBeenCalled()
    expect(api.setWorkspaceContext).toHaveBeenCalledWith(null)
  })

  it('clears scoped workspace state when refresh fails', async () => {
    useAuthStore.setState({
      user: { id: 'person-1', role: 'OWNER' } as any,
      token: accessTokenFor({ clinicId: 'c1', organizationId: 'clinic-org', organizationType: 'CLINIC' }),
      refreshToken: 'invalid-refresh',
      activeWorkspace: {
        id: 'clinic-workspace', scopeType: 'CLINIC', scopeId: 'c1',
        organizationId: 'clinic-org', name: 'Demo', roleKey: 'owner',
      } as any,
      workspaceContexts: [{
        id: 'clinic-workspace', scopeType: 'CLINIC', scopeId: 'c1',
        organizationId: 'clinic-org', name: 'Demo', roleKey: 'owner',
      }] as any,
      permissions: ['patients.read', 'billing.manage'],
      pages: ['patients', 'finance'],
      effectiveRole: 'owner',
    })
    vi.mocked(api.loadTokens).mockReturnValue({ refreshToken: 'invalid-refresh' } as any)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))

    try {
      await expect(useAuthStore.getState().refresh()).rejects.toThrow('Refresh failed')
      const state = useAuthStore.getState()
      expect(state.user).toBeNull()
      expect(state.activeWorkspace).toBeNull()
      expect(state.workspaceContexts).toEqual([])
      expect(state.permissions).toEqual([])
      expect(state.pages).toEqual([])
      expect(api.setWorkspaceContext).toHaveBeenCalledWith(null)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('auth store - workspace switching', () => {

  it('does not activate a sole clinic membership without an explicit active context', async () => {
    const workspace = {
      id: 'clinic-context',
      scopeType: 'CLINIC',
      scopeId: 'c-single',
      organizationId: 'org-single',
      name: 'Single Clinic',
      roleKey: 'doctor',
      roleLabel: 'Врач',
      permissions: ['appointment.read'],
    }

    vi.mocked(api.login).mockResolvedValue({
      user: { id: 'single-user', name: 'Single User', role: 'user' },
      tokens: { accessToken: 'at', refreshToken: 'rt' },
      memberships: [{ clinicId: 'c-single', role: 'doctor' }],
      // Deliberately no activeMembership: membership is not an active selection.
    } as any)
    vi.mocked(api.getMyContexts).mockResolvedValue({ contexts: [workspace] } as any)

    await useAuthStore.getState().login('single', 'pass')

    expect(useAuthStore.getState().activeWorkspace).toBeNull()
    expect(useAuthStore.getState().activeMembership).toBeNull()
    expect(useAuthStore.getState().clinic).toBeNull()
  })

  it('rejects a workspace switch when server identity claims resolve to another organization', async () => {
    const requested = {
      id: 'supplier-workspace',
      scopeType: 'SUPPLIER',
      scopeId: 'supplier-1',
      organizationId: 'supplier-org',
      name: 'Supplier One',
      roleKey: 'supplier_owner',
    } as any
    const previousToken = accessTokenFor({ sub: 'person-1' })
    useAuthStore.setState({
      user: { id: 'person-1', role: 'STUDENT' } as any,
      token: previousToken,
      refreshToken: 'previous-refresh',
      workspaceContexts: [requested],
      activeWorkspace: null,
      permissions: [],
      pages: [],
    })
    vi.mocked(api.switchWorkspace).mockResolvedValue({
      accessToken: accessTokenFor({
        supplierId: 'supplier-1',
        organizationId: 'different-org',
        organizationType: 'SUPPLIER',
      }),
      refreshToken: 'wrong-refresh',
      permissions: ['supplier.manage'],
      pages: ['supplier'],
      effectiveRole: 'supplier_owner',
    } as any)
    vi.mocked(api.getMe).mockResolvedValue({
      user: { id: 'person-1', role: 'STUDENT' },
      memberships: [],
      activeMembership: null,
      permissions: ['supplier.manage'],
      pages: ['supplier'],
      effectiveRole: 'supplier_owner',
      capabilities: {},
    } as any)
    vi.mocked(api.getMyContexts).mockResolvedValue({ contexts: [requested] } as any)

    await expect(useAuthStore.getState().switchWorkspace(requested))
      .rejects.toThrow('Не удалось подтвердить активную организацию по серверному контексту')

    expect(useAuthStore.getState().activeWorkspace).toBeNull()
    expect(useAuthStore.getState().token).toBe(previousToken)
    expect(useAuthStore.getState().refreshToken).toBe('previous-refresh')
    expect(api.setTokens).toHaveBeenCalledTimes(2)
    expect(api.setTokens).toHaveBeenLastCalledWith(previousToken, 'previous-refresh')
    expect(api.setWorkspaceContext).not.toHaveBeenCalled()
  })

  it('does not restore a pending workspace switch after logout', async () => {
    const workspace = {
      id: 'supplier-pending', scopeType: 'SUPPLIER', scopeId: 'supplier-pending',
      organizationId: 'org-pending', name: 'Pending Supplier', roleKey: 'supplier_manager',
    } as any
    let resolveSwitch: (value: any) => void = () => undefined
    vi.mocked(api.switchWorkspace).mockImplementation(
      () => new Promise((resolve) => { resolveSwitch = resolve }),
    )

    const pendingSwitch = useAuthStore.getState().switchWorkspace(workspace)
    useAuthStore.getState().logout()

    resolveSwitch({
      accessToken: 'stale-access-token',
      refreshToken: 'stale-refresh-token',
      permissions: ['supplier.orders.read'],
      pages: ['supplier'],
      effectiveRole: 'supplier_manager',
    })

    await expect(pendingSwitch).resolves.toBe(false)
    expect(useAuthStore.getState().user).toBeNull()
    expect(useAuthStore.getState().activeWorkspace).toBeNull()
    expect(useAuthStore.getState().token).toBeNull()
    expect(api.setTokens).not.toHaveBeenCalled()
    expect(api.clearTokens).toHaveBeenCalled()
    expect(api.invalidateWorkspaceSwitchRequests).toHaveBeenCalled()
  })

  it('does not let a pending legacy clinic switch overwrite a newer workspace', async () => {
    const clinicWorkspace = {
      id: 'clinic-workspace', scopeType: 'CLINIC', scopeId: 'clinic-1',
      organizationId: 'clinic-org', name: 'Clinic One', roleKey: 'doctor',
    } as any
    const supplierWorkspace = {
      id: 'supplier-workspace', scopeType: 'SUPPLIER', scopeId: 'supplier-1',
      organizationId: 'supplier-org', name: 'Supplier One', roleKey: 'supplier_owner',
    } as any
    let resolveClinic: (value: any) => void = () => undefined
    vi.mocked(api.switchClinic).mockImplementation(
      () => new Promise((resolve) => { resolveClinic = resolve }),
    )
    vi.mocked(api.switchWorkspace).mockResolvedValue({
      accessToken: accessTokenFor({ supplierId: 'supplier-1', organizationId: 'supplier-org', organizationType: 'SUPPLIER' }), refreshToken: 'supplier-refresh',
      permissions: ['supplier.orders.read'], pages: ['supplier'],
      effectiveRole: 'supplier_owner',
    } as any)
    vi.mocked(api.getMe).mockResolvedValue({
      user: { id: 'person-1', role: 'user' }, memberships: [],
      activeMembership: null, permissions: ['supplier.orders.read'],
      pages: ['supplier'], effectiveRole: 'supplier_owner', capabilities: {},
    } as any)
    vi.mocked(api.getMyContexts).mockResolvedValue({ contexts: [clinicWorkspace, supplierWorkspace] } as any)

    const clinicSwitch = useAuthStore.getState().switchClinic('clinic-1')
    const workspaceSwitch = useAuthStore.getState().switchWorkspace(supplierWorkspace)
    await expect(workspaceSwitch).resolves.toBe(true)

    resolveClinic({ accessToken: 'stale-clinic-token', refreshToken: 'stale-clinic-refresh' })
    await clinicSwitch

    expect(useAuthStore.getState().activeWorkspace?.id).toBe('supplier-workspace')
    expect(useAuthStore.getState().activeWorkspace?.roleKey).toBe('supplier_owner')
    expect(api.setTokens).toHaveBeenCalledTimes(1)
    expect(api.setTokens).toHaveBeenCalledWith(accessTokenFor({ supplierId: 'supplier-1', organizationId: 'supplier-org', organizationType: 'SUPPLIER' }), 'supplier-refresh')
  })

  it('keeps the last-started workspace selection when switch requests finish out of order', async () => {
    const firstWorkspace = {
      id: 'supplier-first', scopeType: 'SUPPLIER', scopeId: 'supplier-1',
      organizationId: 'org-1', name: 'Supplier One', roleKey: 'supplier_manager',
    } as any
    const secondWorkspace = {
      id: 'supplier-second', scopeType: 'SUPPLIER', scopeId: 'supplier-2',
      organizationId: 'org-2', name: 'Supplier Two', roleKey: 'supplier_owner',
    } as any

    let resolveFirst: (value: any) => void = () => undefined
    let resolveSecond: (value: any) => void = () => undefined
    vi.mocked(api.switchWorkspace)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve }))
    vi.mocked(api.getMe).mockResolvedValue({
      user: { id: 'person-1', name: 'Manager', role: 'user' },
      memberships: [],
      activeMembership: null,
      permissions: ['supplier.orders.read'],
      pages: ['supplier'],
      effectiveRole: 'supplier_manager',
      capabilities: {},
    } as any)
    vi.mocked(api.getMyContexts).mockResolvedValue({ contexts: [firstWorkspace, secondWorkspace] } as any)

    const firstSwitch = useAuthStore.getState().switchWorkspace(firstWorkspace)
    const secondSwitch = useAuthStore.getState().switchWorkspace(secondWorkspace)

    resolveSecond({ accessToken: accessTokenFor({ supplierId: 'supplier-2', organizationId: 'org-2', organizationType: 'SUPPLIER' }), refreshToken: 'second-refresh', permissions: ['supplier.orders.read'], pages: ['supplier'], effectiveRole: 'supplier_owner' })
    await expect(secondSwitch).resolves.toBe(true)

    resolveFirst({ accessToken: 'first-token', refreshToken: 'first-refresh', permissions: ['supplier.products.read'], pages: ['supplier'], effectiveRole: 'supplier_manager' })
    await expect(firstSwitch).resolves.toBe(false)

    expect(useAuthStore.getState().activeWorkspace?.id).toBe('supplier-second')
    expect(useAuthStore.getState().activeWorkspace?.roleKey).toBe('supplier_owner')
    expect(api.setTokens).toHaveBeenCalledTimes(1)
    expect(api.setTokens).toHaveBeenCalledWith(accessTokenFor({ supplierId: 'supplier-2', organizationId: 'org-2', organizationType: 'SUPPLIER' }), 'second-refresh')
  })

  it('switches the selected partner workspace through one canonical context path', async () => {
    const workspace = {
      id: 'supplier-workspace',
      scopeType: 'SUPPLIER',
      scopeId: 'supplier-1',
      organizationId: 'organization-1',
      branchId: 'branch-1',
      name: 'Dental Supply',
      roleKey: 'supplier_manager',
      roleLabel: 'Менеджер поставщика',
      permissions: ['supplier.orders.read', 'supplier.shipments.write'],
      personType: 'supplier',
    } as any

    vi.mocked(api.switchWorkspace).mockResolvedValue({
      accessToken: accessTokenFor({ supplierId: 'supplier-1', organizationId: 'organization-1', organizationType: 'SUPPLIER', branchId: 'branch-1' }),
      refreshToken: 'new-refresh-token',
      permissions: ['supplier.orders.read', 'supplier.shipments.write'],
      pages: ['supplier'],
      effectiveRole: 'supplier_manager',
    } as any)
    vi.mocked(api.getMe).mockResolvedValue({
      user: { id: 'person-1', name: 'Manager', role: 'user' },
      memberships: [],
      activeMembership: null,
      permissions: ['supplier.orders.read', 'supplier.shipments.write'],
      pages: ['supplier'],
      effectiveRole: 'supplier_manager',
      capabilities: {},
    } as any)
    vi.mocked(api.getMyContexts).mockResolvedValue({ contexts: [workspace] } as any)

    const onWorkspaceSwitched = vi.fn()
    window.addEventListener('dentvision:workspace-switched', onWorkspaceSwitched)
    try {
      const switched = await useAuthStore.getState().switchWorkspace(workspace)

      expect(switched).toBe(true)
      expect(api.switchWorkspace).toHaveBeenCalledWith('SUPPLIER', 'supplier-1', 'branch-1')
      expect(api.setTokens).toHaveBeenCalledWith(accessTokenFor({ supplierId: 'supplier-1', organizationId: 'organization-1', organizationType: 'SUPPLIER', branchId: 'branch-1' }), 'new-refresh-token')
      expect(useAuthStore.getState().activeWorkspace?.id).toBe('supplier-workspace')
      expect(useAuthStore.getState().activeWorkspace?.roleKey).toBe('supplier_manager')
      expect(useAuthStore.getState().activeWorkspace?.branchId).toBe('branch-1')
      expect(useWorkspaceStore.getState().activeWorkspace?.id).toBe('supplier-workspace')
      expect(useWorkspaceStore.getState().context.focusId).toBe('supplier-workspace')
      expect(api.setWorkspaceContext).toHaveBeenCalled()
      expect(onWorkspaceSwitched).toHaveBeenCalledTimes(1)
      expect((onWorkspaceSwitched.mock.calls[0][0] as CustomEvent).detail).toMatchObject({
        id: 'supplier-workspace',
        scopeType: 'SUPPLIER',
        organizationId: 'organization-1',
        branchId: 'branch-1',
      })
    } finally {
      window.removeEventListener('dentvision:workspace-switched', onWorkspaceSwitched)
    }
  })
})
