import { describe, expect, it } from 'vitest'
import { beginWorkspaceRequest, buildWorkspaceBranchesQueryKey, contextRequestHeaders, filterWorkspaceContexts, isWorkspaceRequestCurrent, resolveActiveWorkspaceContext, resolveGlobalRoleLabel, selectWorkspaceContext, workflowContext, workspaceContextFrom } from './workspaceContext'

describe('workspace context contract', () => {
  const source = {
    id: 'workspace-a',
    scopeType: 'DIAGNOSTIC_CENTER',
    organizationId: 'org-a',
    branchId: 'branch-a',
    roleKey: 'diagnostic_owner',
    roleLabel: 'Владелец диагностического центра',
    permissions: ['diagnostics.read', 'diagnostics.write'],
    ownDataOnly: false,
    personType: 'DIAGNOSTIC_OWNER',
  }

  it('normalizes organization, branch, role, permissions and data scope into one contract', () => {
    const context = workspaceContextFrom(source)
    expect(context.workspaceId).toBe('workspace-a')
    expect(context.organizationId).toBe('org-a')
    expect(context.branchId).toBe('branch-a')
    expect(context.roleKey).toBe('diagnostic_owner')
    expect(context.dataScope).toEqual({ organizationId: 'org-a', branchId: 'branch-a', ownDataOnly: false })
    expect(context.queue).toEqual({ key: 'workspace', itemCount: null })
    expect(context.entity).toEqual({ type: 'workspace', id: 'workspace-a' })
  })

  it('isolates branch-list cache entries by user and active membership', () => {
    const identity = {
      userId: 'user-a',
      workspaceId: 'membership-a',
      scopeType: 'DIAGNOSTIC_CENTER',
      scopeId: 'center-a',
      organizationId: 'org-a',
      branchId: 'branch-1',
      roleKey: 'diagnostic_operator',
    }
    const key = buildWorkspaceBranchesQueryKey(identity)

    expect(key).toEqual([
      'workspace-branches',
      'user-a',
      'membership-a',
      'DIAGNOSTIC_CENTER',
      'org-a',
      'center-a',
      'branch-1',
      'diagnostic_operator',
    ])
    expect(buildWorkspaceBranchesQueryKey({ ...identity, userId: 'user-b' })).not.toEqual(key)
    expect(buildWorkspaceBranchesQueryKey({ ...identity, workspaceId: 'membership-b' })).not.toEqual(key)
    expect(buildWorkspaceBranchesQueryKey({ ...identity, roleKey: 'diagnostic_finance' })).not.toEqual(key)
  })

  it('carries workflow and entity without changing authorization scope', () => {
    const context = workspaceContextFrom(source)
    const next = workflowContext(context, 'diagnostic-report', 'validation', { type: 'study', id: 'study-a' }, 'worklist')
    expect(next.organizationId).toBe('org-a')
    expect(next.branchId).toBe('branch-a')
    expect(next.queue.key).toBe('worklist')
    expect(next.workflow).toEqual({ key: 'diagnostic-report', step: 'validation' })
    expect(next.entity).toEqual({ type: 'study', id: 'study-a' })
  })

  it('produces only context metadata headers, never resource ids as authorization proof', () => {
    const headers = contextRequestHeaders(workspaceContextFrom(source))
    expect(headers['X-DentVision-Organization-Id']).toBe('org-a')
    expect(headers['X-DentVision-Branch-Id']).toBe('branch-a')
    expect(headers['X-DentVision-Workspace-Id']).toBe('workspace-a')
  })

  it('prefers the exact active scope over the first membership', () => {
    const contexts = [
      { scopeId: 'supplier-a', organizationId: 'org-a' },
      { scopeId: 'supplier-b', organizationId: 'org-b' },
    ]
    expect(selectWorkspaceContext(contexts, { scopeId: 'supplier-b', organizationId: 'org-b' })?.scopeId).toBe('supplier-b')
  })

  it('falls back to the canonical organization id when the legacy scope is unavailable', () => {
    const contexts = [
      { scopeId: 'lecturer-a', organizationId: 'org-a' },
      { scopeId: 'lecturer-b', organizationId: 'org-b' },
    ]
    expect(selectWorkspaceContext(contexts, { organizationId: 'org-b' })?.scopeId).toBe('lecturer-b')
  })

  it('matches the active scope and organization as one identity', () => {
    const contexts = [
      { scopeId: 'shared-supplier', organizationId: 'org-a' },
      { scopeId: 'shared-supplier', organizationId: 'org-b' },
    ]
    expect(selectWorkspaceContext(contexts, {
      scopeId: 'shared-supplier',
      organizationId: 'org-b',
    })?.organizationId).toBe('org-b')
  })

  it('does not bind a stale scope claim to a different organization', () => {
    const contexts = [
      { scopeId: 'shared-supplier', organizationId: 'org-a' },
      { scopeId: 'supplier-b', organizationId: 'org-b' },
    ]
    expect(selectWorkspaceContext(contexts, {
      scopeId: 'shared-supplier',
      organizationId: 'org-b',
    })).toBeNull()
  })

  it('fails closed when organization-only matching is ambiguous', () => {
    const contexts = [
      { scopeId: 'clinic-owner', organizationId: 'org-a' },
      { scopeId: 'clinic-doctor', organizationId: 'org-a' },
    ]
    expect(selectWorkspaceContext(contexts, { organizationId: 'org-a' })).toBeNull()
  })

  it('fails closed when a legacy scope matches more than one context', () => {
    const contexts = [
      { scopeId: 'shared-scope', organizationId: 'org-a' },
      { scopeId: 'shared-scope', organizationId: 'org-b' },
    ]
    expect(selectWorkspaceContext(contexts, { scopeId: 'shared-scope' })).toBeNull()
  })

  it('fails closed when the active identity does not match an available membership', () => {
    const contexts = [
      { scopeId: 'supplier-a', organizationId: 'org-a' },
      { scopeId: 'supplier-b', organizationId: 'org-b' },
    ]
    expect(selectWorkspaceContext(contexts, { scopeId: 'missing', organizationId: 'missing' })).toBeNull()
  })

  it('does not let a matching workspace id bypass a mismatched organization identity', () => {
    const contexts = [
      { id: 'workspace-a', scopeId: 'supplier-a', organizationId: 'org-a' },
    ]
    expect(resolveActiveWorkspaceContext(contexts, {
      id: 'workspace-a',
      scopeId: 'supplier-a',
      organizationId: 'org-b',
    })).toBeNull()
  })

  it('uses the exact scoped identity before a stale workspace id', () => {
    const contexts = [
      { id: 'workspace-a', scopeId: 'supplier-a', organizationId: 'org-a' },
      { id: 'workspace-b', scopeId: 'supplier-b', organizationId: 'org-b' },
    ]
    expect(resolveActiveWorkspaceContext(contexts, {
      id: 'workspace-a',
      scopeId: 'supplier-b',
      organizationId: 'org-b',
    })?.id).toBe('workspace-b')
  })

  it('uses an id-only fallback only when no canonical identity is available', () => {
    const contexts = [
      { id: 'workspace-a', scopeId: 'supplier-a', organizationId: 'org-a' },
    ]
    expect(resolveActiveWorkspaceContext(contexts, { id: 'workspace-a' })?.id).toBe('workspace-a')
    expect(resolveActiveWorkspaceContext(contexts, { id: 'missing' })).toBeNull()
  })

  it('can require explicit selection even when only one membership exists', () => {
    const single = [{ scopeId: 'supplier-a', organizationId: 'org-a' }]
    expect(selectWorkspaceContext(single, {}, { allowSingleFallback: false })).toBeNull()
    expect(selectWorkspaceContext(single, { scopeId: 'supplier-a' }, { allowSingleFallback: false })?.scopeId)
      .toBe('supplier-a')
  })

  it('requires an explicit active context even when there is only one membership', () => {
    const single = [{ scopeId: 'supplier-a', organizationId: 'org-a' }]
    expect(selectWorkspaceContext(single)).toBeNull()
    expect(selectWorkspaceContext(single, {}, { allowSingleFallback: false })).toBeNull()
    expect(selectWorkspaceContext(single, { scopeId: 'supplier-a' })?.scopeId).toBe('supplier-a')
    expect(selectWorkspaceContext(single, { organizationId: 'org-a' })?.scopeId).toBe('supplier-a')
  })

  it('allows single-membership fallback only when the caller explicitly opts in', () => {
    const single = [{ scopeId: 'supplier-a', organizationId: 'org-a' }]
    expect(selectWorkspaceContext(single, {}, { allowSingleFallback: true })?.scopeId).toBe('supplier-a')
  })
  
  it('invalidates stale workspace responses after a newer switch starts', () => {
    const generationRef = { current: 0 };
    const first = beginWorkspaceRequest(generationRef);
    const second = beginWorkspaceRequest(generationRef);

    expect(isWorkspaceRequestCurrent(generationRef, first)).toBe(false);
    expect(isWorkspaceRequestCurrent(generationRef, second)).toBe(true);
    beginWorkspaceRequest(generationRef);
    expect(isWorkspaceRequestCurrent(generationRef, second)).toBe(false);
  })
})

describe('global participant role label', () => {
  const getRoleDisplayLabel = (role: string) => ({
    student: 'Студент',
    superadmin: 'Super Admin',
    support: 'Поддержка',
    user: 'Участник',
  }[role.toLowerCase()] || role)

  it('renders canonical labels for global users without organization workspaces', () => {
    expect(resolveGlobalRoleLabel(['student'], getRoleDisplayLabel)).toBe('Студент')
    expect(resolveGlobalRoleLabel(['superadmin'], getRoleDisplayLabel)).toBe('Super Admin')
    expect(resolveGlobalRoleLabel(['support'], getRoleDisplayLabel)).toBe('Поддержка')
  })

  it('uses the resolved global role when the token role is generic', () => {
    expect(resolveGlobalRoleLabel(['user'], getRoleDisplayLabel, 'Поддержка')).toBe('Поддержка')
  })

  it('does not display an unresolved internal role key or a generic fallback', () => {
    expect(resolveGlobalRoleLabel(['unmapped_role'], getRoleDisplayLabel, 'Пользователь')).toBe('Участник экосистемы')
  })
  it('searches workspaces by organization name, role, branch, and localized type', () => {
    const spaces = [
      { name: 'Dental City', scopeType: 'CLINIC', scopeId: 'clinic-1', roleLabel: 'Врач', branchId: 'branch-north' },
      { name: 'Ortho Lab', scopeType: 'LABORATORY', scopeId: 'lab-1', roleLabel: 'Зубной техник', branchId: 'branch-south' },
      { name: 'Dent Supply', scopeType: 'SUPPLIER', scopeId: 'supplier-1', roleLabel: 'Менеджер', branchId: 'branch-west' },
    ]
    expect(filterWorkspaceContexts(spaces, 'ortho').map((space) => space.scopeId)).toEqual(['lab-1'])
    expect(filterWorkspaceContexts(spaces, 'зубной техник').map((space) => space.scopeId)).toEqual(['lab-1'])
    expect(filterWorkspaceContexts(spaces, 'branch-west').map((space) => space.scopeId)).toEqual(['supplier-1'])
    expect(filterWorkspaceContexts(spaces, 'Поставщики', (space) => space.scopeType === 'SUPPLIER' ? ['Поставщики и партнёры'] : []).map((space) => space.scopeId)).toEqual(['supplier-1'])
    expect(filterWorkspaceContexts(spaces, '  ').map((space) => space.scopeId)).toEqual(['clinic-1', 'lab-1', 'supplier-1'])
  })

})
