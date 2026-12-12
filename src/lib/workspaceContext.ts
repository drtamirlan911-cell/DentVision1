/**
 * Canonical client-side context contract.
 *
 * Product invariant:
 * Identity -> Active Workspace -> Organization -> Branch -> Role
 * -> Permission -> Data Scope -> AI Context -> Workflow
 *
 * This is an adapter around the existing IAM workspace payload, not a second
 * authorization system. Server IAM remains authoritative.
 */

export type WorkspaceScopeType =
  | 'CLINIC'
  | 'DIAGNOSTIC_CENTER'
  | 'LABORATORY'
  | 'SUPPLIER'
  | 'LECTURER'
  | 'ACADEMY'
  | 'PARTNER'
  | string

export interface WorkspaceContextContract {
  workspaceId: string
  scopeType: WorkspaceScopeType
  organizationId: string | null
  branchId: string | null
  roleKey: string
  roleLabel: string
  permissions: string[]
  dataScope: {
    organizationId: string | null
    branchId: string | null
    ownDataOnly: boolean
  }
  participant: string | null
  queue: {
    key: string
    itemCount?: number | null
  }
  entity: {
    type: string
    id: string | null
  }
  workflow: {
    key: string
    step: string | null
  }
}

export interface WorkspaceContextSource {
  id: string
  scopeType: string
  scopeId?: string | null
  organizationId?: string | null
  branchId?: string | null
  roleKey?: string | null
  role?: string | null
  roleLabel?: string | null
  permissions?: string[]
  ownDataOnly?: boolean
  personType?: string | null
}

let activeWorkspaceContext: WorkspaceContextContract | null = null

export function setActiveWorkspaceContext(context: WorkspaceContextContract | null): void {
  activeWorkspaceContext = context
}

export function getActiveWorkspaceContext(): WorkspaceContextContract | null {
  return activeWorkspaceContext
}

const normalize = (value?: string | null) => {
  const v = String(value || '').trim()
  return v || null
}


export interface WorkspaceBranchesQueryIdentity {
  userId?: string | null
  workspaceId?: string | null
  scopeType?: string | null
  scopeId?: string | null
  organizationId?: string | null
  branchId?: string | null
  roleKey?: string | null
}

/**
 * Branch visibility is scoped to the authenticated user and active membership.
 * The QueryClient survives logout, so an organization-only key can reuse a
 * previous member's branch list after another user signs in to the same org.
 */
export function buildWorkspaceBranchesQueryKey(identity: WorkspaceBranchesQueryIdentity) {
  return [
    'workspace-branches',
    normalize(identity.userId),
    normalize(identity.workspaceId),
    normalize(identity.scopeType)?.toUpperCase() || null,
    normalize(identity.organizationId),
    normalize(identity.scopeId),
    normalize(identity.branchId),
    normalize(identity.roleKey),
  ] as const
}

/**
 * Resolve a global participant role when the authenticated user has no
 * organization workspace. This is a presentation-only label; IAM remains
 * authoritative for permissions and workspace selection.
 */
export function resolveGlobalRoleLabel(
  candidates: readonly (string | null | undefined)[],
  getRoleDisplayLabel: (role: string) => string,
  fallbackLabel?: string | null,
): string {
  const isGenericLabel = (label?: string | null) =>
    !label?.trim() || /^(?:участник(?: экосистемы)?|member|participant|user|пользователь)$/i.test(label.trim())

  for (const candidate of candidates) {
    const role = normalize(candidate)
    if (!role) continue
    const label = normalize(getRoleDisplayLabel(role))
    if (label && !isGenericLabel(label) && label.toLowerCase() !== role.toLowerCase()) return label
  }

  const fallback = normalize(fallbackLabel)
  return fallback && !isGenericLabel(fallback) ? fallback : 'Участник экосистемы'
}

export interface WorkspaceSelectionCandidate {
  scopeId: string
  organizationId?: string | null
}

export interface WorkspaceSelectionIdentity {
  id?: string | null
  scopeId?: string | null
  organizationId?: string | null
}

/**
 * Resolve an authenticated active workspace against the current membership
 * read model. When canonical scope information exists it always wins over a
 * coincidentally matching workspace id; ID-only fallback is reserved for old
 * snapshots that contain no scope/organization identity at all.
 */
export function resolveActiveWorkspaceContext<T extends WorkspaceSelectionCandidate & { id: string }>(
  contexts: readonly T[],
  active: WorkspaceSelectionIdentity = {},
): T | null {
  const activeScopeId = normalize(active.scopeId)
  const activeOrganizationId = normalize(active.organizationId)

  if (activeScopeId || activeOrganizationId) {
    return selectWorkspaceContext(contexts, {
      scopeId: activeScopeId,
      organizationId: activeOrganizationId,
    }, { allowSingleFallback: false })
  }

  const activeId = normalize(active.id)
  if (!activeId) return null
  const idMatches = contexts.filter((context) => context.id === activeId)
  return idMatches.length === 1 ? idMatches[0] : null
}

/**
 * Preserve the workspace the user explicitly selected. The active legacy
 * entity scope is the strongest match; Organization.id is the canonical
 * fallback. Never silently choose among multiple organizations.
 */
export function selectWorkspaceContext<T extends WorkspaceSelectionCandidate>(
  contexts: readonly T[],
  active: WorkspaceSelectionIdentity = {},
  options: { allowSingleFallback?: boolean } = { allowSingleFallback: false },
): T | null {
  if (contexts.length === 0) return null

  const activeScopeId = normalize(active.scopeId)
  const activeOrganizationId = normalize(active.organizationId)

  if (activeScopeId) {
    const scopeMatches = contexts.filter((context) => normalize(context.scopeId) === activeScopeId)

    // When both identifiers are available they describe one identity, not
    // independent fallbacks. Prefer the exact pair; never let a stale scope
    // claim bind the session to another organization.
    if (activeOrganizationId) {
      const exactMatches = scopeMatches.filter(
        (context) => normalize(context.organizationId) === activeOrganizationId,
      )
      if (exactMatches.length === 1) return exactMatches[0]
      if (exactMatches.length > 1) return null

      // Older contexts may not carry a canonical organization ID. A legacy
      // scope is acceptable only when it identifies exactly one such context.
      if (scopeMatches.length === 1 && !normalize(scopeMatches[0].organizationId)) {
        return scopeMatches[0]
      }
      return null
    }

    return scopeMatches.length === 1 ? scopeMatches[0] : null
  }

  if (activeOrganizationId) {
    const organizationMatches = contexts.filter(
      (context) => normalize(context.organizationId) === activeOrganizationId,
    )
    return organizationMatches.length === 1 ? organizationMatches[0] : null
  }

  const hasActiveIdentity = Boolean(activeScopeId || activeOrganizationId)
  if (hasActiveIdentity) return null

  return options.allowSingleFallback === true && contexts.length === 1 ? contexts[0] : null
}

export function workspaceContextFrom(source: WorkspaceContextSource, fallbackPermissions: string[] = []): WorkspaceContextContract {
  const organizationId = normalize(source.organizationId)
  const branchId = normalize(source.branchId)
  const roleKey = normalize(source.roleKey || source.role) || 'user'
  const permissions = Array.from(new Set([...(source.permissions || []), ...fallbackPermissions])).sort()

  return {
    workspaceId: source.id,
    scopeType: source.scopeType,
    organizationId,
    branchId,
    roleKey,
    roleLabel: normalize(source.roleLabel) || roleKey,
    permissions,
    dataScope: {
      organizationId,
      branchId,
      ownDataOnly: Boolean(source.ownDataOnly),
    },
    participant: normalize(source.personType),
    queue: {
      key: 'workspace',
      itemCount: null,
    },
    entity: {
      type: 'workspace',
      id: source.id,
    },
    workflow: {
      key: 'workspace',
      step: null,
    },
  }
}

export function workflowContext(
  context: WorkspaceContextContract,
  workflowKey: string,
  step?: string | null,
  entity?: { type: string; id: string | null },
  queueKey?: string | null,
): WorkspaceContextContract {
  return {
    ...context,
    queue: { ...context.queue, key: normalize(queueKey) || context.queue.key },
    entity: entity || context.entity,
    workflow: { key: workflowKey || 'workspace', step: normalize(step) },
  }
}

export function contextRequestHeaders(context: WorkspaceContextContract): Record<string, string> {
  const headers: Record<string, string> = {
    'X-DentVision-Workspace-Id': context.workspaceId,
    'X-DentVision-Role': context.roleKey,
  }
  if (context.organizationId) headers['X-DentVision-Organization-Id'] = context.organizationId
  if (context.branchId) headers['X-DentVision-Branch-Id'] = context.branchId
  if (context.workflow.key !== 'workspace') headers['X-DentVision-Workflow'] = context.workflow.key
  return headers
}


/** Monotonic request guard for async workspace loads and mutations. */
export interface WorkspaceRequestGenerationRef {
  current: number;
}

export function beginWorkspaceRequest(ref: WorkspaceRequestGenerationRef): number {
  ref.current += 1;
  return ref.current;
}

export function isWorkspaceRequestCurrent(
  ref: WorkspaceRequestGenerationRef,
  generation: number,
): boolean {
  return ref.current === generation;
}


export interface WorkspaceSearchFields {
  name?: string | null
  scopeType?: string | null
  scopeId?: string | null
  organizationId?: string | null
  branchId?: string | null
  roleLabel?: string | null
  role?: string | null
  roleKey?: string | null
}

/** Search available workspaces by organization, type, role, or branch. */
export function filterWorkspaceContexts<T extends WorkspaceSearchFields>(
  contexts: readonly T[],
  query: string,
  additionalTerms: (context: T) => readonly (string | null | undefined)[] = () => [],
): T[] {
  const normalizedQuery = query.trim().toLocaleLowerCase()
  if (!normalizedQuery) return [...contexts]

  return contexts.filter((context) => {
    const values = [
      context.name,
      context.scopeType,
      context.scopeId,
      context.organizationId,
      context.branchId,
      context.roleLabel,
      context.role,
      context.roleKey,
      ...additionalTerms(context),
    ]
    return values.some((value) => String(value || '').toLocaleLowerCase().includes(normalizedQuery))
  })
}
