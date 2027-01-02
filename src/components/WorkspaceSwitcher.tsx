import { createPortal } from 'react-dom'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { BriefcaseBusiness, Building2, Check, ChevronDown, FlaskConical, GraduationCap, Loader2, Plus, Store, GitBranch } from 'lucide-react'

import { cn } from '@/lib/utils'
import { getRoleDisplayLabel, useAuth, type WorkspaceContext as AuthWorkspaceContext } from '@/store/auth.store'
import { useToast } from '@/components/ui/ds/Toast'
import { queryKeys } from '@/queries/keys'
import { buildWorkspaceBranchesQueryKey, resolveActiveWorkspaceContext, resolveGlobalRoleLabel } from '@/lib/workspaceContext'
import { getWorkspaceHomeTarget, getWorkspaceTypeLabel, matchesWorkspaceSearch, resolveWorkspaceRoleLabel } from '@/lib/workspaceNavigation'
import * as api from '@/utils/api'

type ScopeType = 'CLINIC' | 'DIAGNOSTIC_CENTER' | 'LABORATORY' | 'MEDICAL_LAB' | 'MEDICAL_LABORATORY' | 'DENTAL_LAB' | 'DENTAL_LABORATORY' | 'SUPPLIER' | 'SUPPLIER_COMPANY' | 'LECTURER' | 'ACADEMY' | 'PARTNER' | 'EMPLOYER'

type WorkspaceContext = AuthWorkspaceContext & { scopeType: ScopeType; role?: string }

const TYPE_ICON: Record<ScopeType, typeof Building2> = {
  CLINIC: Building2,
  DIAGNOSTIC_CENTER: FlaskConical,
  LABORATORY: FlaskConical,
  MEDICAL_LAB: FlaskConical,
  MEDICAL_LABORATORY: FlaskConical,
  DENTAL_LAB: FlaskConical,
  DENTAL_LABORATORY: FlaskConical,
  SUPPLIER: Store,
  SUPPLIER_COMPANY: Store,
  LECTURER: GraduationCap,
  ACADEMY: GraduationCap,
  PARTNER: Building2,
  EMPLOYER: BriefcaseBusiness,
}

function workspaceRoleLabel(workspace: WorkspaceContext): string {
  return resolveWorkspaceRoleLabel(
    workspace.roleKey,
    workspace.role,
    workspace.roleLabel,
    getRoleDisplayLabel,
  )
}

function workspaceTypeLabel(workspace: WorkspaceContext): string {
  return getWorkspaceTypeLabel(workspace.scopeType, workspace.roleKey || workspace.role)
}

const GROUPS: Array<{ label: string; types: ScopeType[] }> = [
  { label: 'Клиники', types: ['CLINIC'] },
  { label: 'Диагностические центры', types: ['DIAGNOSTIC_CENTER'] },
  { label: 'Лаборатории', types: ['LABORATORY', 'MEDICAL_LAB', 'MEDICAL_LABORATORY', 'DENTAL_LAB', 'DENTAL_LABORATORY'] },
  { label: 'Поставщики', types: ['SUPPLIER', 'SUPPLIER_COMPANY'] },
  { label: 'Академия', types: ['LECTURER', 'ACADEMY'] },
  { label: 'Партнёры', types: ['PARTNER'] },
  { label: 'Работодатели', types: ['EMPLOYER'] },
]

export function WorkspaceSwitcher({ className }: { className?: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { user, isAuthenticated, activeWorkspace, switchWorkspace } = useAuth()
  const [open, setOpen] = useState(false)
  const [branchListOpen, setBranchListOpen] = useState(false)
  const [pendingWorkspace, setPendingWorkspace] = useState<WorkspaceContext | null>(null)
  const [workspaceSearch, setWorkspaceSearch] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [menuPosition, setMenuPosition] = useState({ top: 0, left: 0, width: 304 })
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  const { data: workspaces = [], isLoading: workspacesLoading } = useQuery<WorkspaceContext[]>({
    queryKey: ['workspaces', user?.id],
    queryFn: async () => {
      const res = await api.getMyContexts()
      return (res.contexts || []) as WorkspaceContext[]
    },
    enabled: !!user && isAuthenticated,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  })

  const updateMenuPosition = () => {
    const rect = buttonRef.current?.getBoundingClientRect()
    if (!rect) return
    const width = Math.min(304, window.innerWidth - 24)
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))
    const maxHeight = Math.min(560, window.innerHeight - 24)
    const availableBelow = window.innerHeight - rect.bottom - 20
    const top = availableBelow >= Math.min(maxHeight, 280)
      ? rect.bottom + 8
      : Math.max(12, rect.top - maxHeight - 8)
    setMenuPosition({ top, left, width })
  }

  useEffect(() => {
    const openFromSidebar = () => {
      setWorkspaceSearch('')
      setBranchListOpen(false)
      setPendingWorkspace(null)
      updateMenuPosition()
      setOpen(true)
    }
    window.addEventListener('dentvision:open-workspace-switcher', openFromSidebar)
    return () => window.removeEventListener('dentvision:open-workspace-switcher', openFromSidebar)
  }, [])

  useEffect(() => {
    if (!open) return
    updateMenuPosition()
    const onDoc = (e: MouseEvent) => {
      const target = e.target as Node
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
      setBranchListOpen(false)
      setPendingWorkspace(null)
      setWorkspaceSearch('')
    }
    const onViewport = () => updateMenuPosition()
    document.addEventListener('mousedown', onDoc)
    window.addEventListener('resize', onViewport)
    window.addEventListener('scroll', onViewport, true)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      window.removeEventListener('resize', onViewport)
      window.removeEventListener('scroll', onViewport, true)
    }
  }, [open, workspacesLoading])

  const current = useMemo(() => {
    // A membership list is not proof of an active session. Prefer the full
    // server-confirmed scope + organization identity. A stale workspace id
    // must never bypass a mismatched or ambiguous canonical identity.
    if (!activeWorkspace) return null
    const resolved = resolveActiveWorkspaceContext(workspaces, {
      id: activeWorkspace.id,
      scopeId: activeWorkspace.scopeId,
      organizationId: activeWorkspace.organizationId,
    })
    // The authenticated workspace token is authoritative for the selected
    // branch when a branch-scoped user has more than one assignment.
    return resolved && activeWorkspace.branchId
      ? { ...resolved, branchId: activeWorkspace.branchId }
      : resolved
  }, [workspaces, activeWorkspace])
  const isGenericRoleLabel = (label?: string | null) =>
    !label?.trim() || /^(?:участник(?: экосистемы)?|member|participant|user|пользователь)$/i.test(label.trim())
  const activeRoleLabel = useMemo(() => {
    if (!current) {
      // Global participants (student, patient, superadmin, support) may have no
      // organization workspace. Keep their authenticated role visible without
      // manufacturing or selecting an organization context.
      if (workspaces.length === 0) {
        return resolveGlobalRoleLabel(
          [(user as any)?.platformRole, (user as any)?.role],
          getRoleDisplayLabel,
        )
      }
      return t('platform.workspace_choose', { defaultValue: 'Контекст не выбран' })
    }
    // The selected membership is authoritative; global role is only a fallback
    // for accounts that have no organization workspace at all.
    const scopedLabel = resolveWorkspaceRoleLabel(
      current.roleKey,
      current.role,
      current.roleLabel,
      getRoleDisplayLabel,
    )
    if (!isGenericRoleLabel(scopedLabel)) return scopedLabel
    return 'Участник экосистемы'
  }, [current, workspaces.length, user, t])

  interface BranchOption { id: string; name: string; code?: string | null; active?: boolean }
  const branchWorkspace = pendingWorkspace || current
  const { data: branches = [], isFetching: branchesLoading } = useQuery<BranchOption[]>({
    queryKey: buildWorkspaceBranchesQueryKey({
      userId: user?.id,
      workspaceId: branchWorkspace?.id,
      scopeType: branchWorkspace?.scopeType,
      scopeId: branchWorkspace?.scopeId,
      organizationId: branchWorkspace?.organizationId,
      branchId: branchWorkspace?.branchId,
      roleKey: branchWorkspace?.roleKey || branchWorkspace?.role,
    }),
    queryFn: async ({ signal }) => {
      if (!branchWorkspace) return []
      const params = branchWorkspace.organizationId ? { organizationId: branchWorkspace.organizationId } : branchWorkspace.scopeType === 'CLINIC' ? { clinicId: branchWorkspace.scopeId } : {}
      if (!params.organizationId && !params.clinicId) return []
      return (await api.listBranches(params, signal)) as BranchOption[]
    },
    // The active branch label comes from /iam/me/contexts. Fetch the directory
    // only for an expanded active selector or an explicit pending-workspace
    // selection flow; opening the menu alone remains network-idle.
    enabled: Boolean(branchWorkspace && isAuthenticated && open && (branchListOpen || pendingWorkspace)),
    staleTime: 30_000,
  })



  const activeBranch = useMemo(
    () => branches.find((branch) => branch.id === current?.branchId)
      || (current?.branchId && current.branchName
        ? { id: current.branchId, name: current.branchName, code: current.branchCode }
        : null),
    [branches, current?.branchId, current?.branchName, current?.branchCode],
  )

  const grouped = useMemo(() => {
    const query = workspaceSearch.trim().toLocaleLowerCase()
    return GROUPS.map((g) => ({
      ...g,
      items: workspaces.filter((workspace) => {
        if (!g.types.includes(workspace.scopeType)) return false
        if (!query) return true
        return matchesWorkspaceSearch([
          workspace.name,
          workspaceTypeLabel(workspace),
          workspaceRoleLabel(workspace),
          workspace.scopeId,
        ], query, workspace.id === current?.id)
      }),
    })).filter((g) => g.items.length > 0)
  }, [workspaces, workspaceSearch, current?.id])

  if (!isAuthenticated) return null
  if (workspacesLoading) return null
  if (workspaces.length === 0) {
    // Patients, students, platform support and other global participants may have
    // no organization workspace, but their active role must still be visible.
    return (
      <div
        data-testid="workspace-role-indicator"
        role="status"
        aria-label={`Роль: ${activeRoleLabel}`}
        title={activeRoleLabel}
        className={cn('flex min-h-11 items-center rounded-xl border border-bdr-strong bg-surface-raised px-3 text-xs font-semibold text-txt-primary', className)}
      >
        {activeRoleLabel}
      </div>
    )
  }

  const Icon = TYPE_ICON[current?.scopeType || 'CLINIC'] || Building2

  const pick = async (ws: WorkspaceContext) => {
    if (busyId) return
    if (ws.branchSelectionRequired && !ws.branchId) {
      setPendingWorkspace(ws)
      setBranchListOpen(true)
      return
    }
    setPendingWorkspace(null)
    setBranchListOpen(false)
    const home = getWorkspaceHomeTarget({ scopeType: ws.scopeType, roleKey: ws.roleKey || ws.role })
    if (current?.id === ws.id) {
      setOpen(false)
      setBranchListOpen(false)
      if (home) navigate(home.path)
      else if (ws.scopeType === 'CLINIC' && !location.pathname.startsWith('/crm')) navigate('/crm/schedule')
      return
    }

    setBusyId(ws.id)
    try {
      const switched = await switchWorkspace(ws)
      if (!switched) return
      toast.success(`Активно рабочее пространство: ${ws.name}`)
      setOpen(false)
      setBranchListOpen(false)
      setPendingWorkspace(null)

      if (home) navigate(home.path)
      else if (ws.scopeType === 'CLINIC' && !location.pathname.startsWith('/crm')) navigate('/crm/schedule')
    } catch (e) {
      toast.error((e as Error)?.message || 'Не удалось переключить рабочее пространство')
    } finally {
      setBusyId(null)
    }
  }

  const pickBranch = async (branch: BranchOption) => {
    const targetWorkspace = pendingWorkspace || current
    const enteringWorkspace = Boolean(pendingWorkspace)
    if (!targetWorkspace || busyId) return
    if (targetWorkspace.branchId === branch.id && !enteringWorkspace) {
      setOpen(false)
      setBranchListOpen(false)
      return
    }
    setBusyId(`branch:${branch.id}`)
    try {
      const selected = { ...targetWorkspace, branchId: branch.id, branchSelectionRequired: false }
      const switched = await switchWorkspace(selected)
      if (!switched) return
      queryClient.setQueryData<WorkspaceContext[]>(
        ['workspaces', user?.id],
        (items) => items?.map((item) =>
          item.id === selected.id
            ? { ...item, branchId: branch.id, branchName: branch.name, branchCode: branch.code ?? undefined, branchSelectionRequired: false }
            : item,
        ),
      )
      toast.success(enteringWorkspace
        ? `Активно рабочее пространство: ${selected.name} · ${branch.name}`
        : `Филиал: ${branch.name}`)
      setOpen(false)
      setBranchListOpen(false)
      setPendingWorkspace(null)
      setWorkspaceSearch('')
      if (enteringWorkspace) {
        const home = getWorkspaceHomeTarget({ scopeType: selected.scopeType, roleKey: selected.roleKey || selected.role })
        if (home) navigate(home.path)
        else if (selected.scopeType === 'CLINIC' && !location.pathname.startsWith('/crm')) navigate('/crm/schedule')
      }
    } catch (e) {
      toast.error((e as Error)?.message || 'Не удалось переключить филиал')
    } finally {
      setBusyId(null)
    }
  }

  const menu = open ? createPortal(
    <div
      ref={menuRef}
      className="fixed z-[1000] rounded-2xl border border-bdr-strong bg-surface-raised shadow-elev-3 p-1.5 overflow-y-auto overscroll-contain"
      style={{ top: menuPosition.top, left: menuPosition.left, width: menuPosition.width, maxHeight: Math.min(560, window.innerHeight - menuPosition.top - 12) }}
      role="menu"
      aria-label="Организация и филиал"
      data-testid="workspace-switcher-menu"
    >
      <div className="px-2 py-1.5 border-b border-bdr-subtle mb-1">
        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-txt-muted">Рабочее пространство</p>
        <p className="text-[11px] text-txt-secondary mt-0.5">Организация · роль · филиал</p>
      </div>
      {workspaces.length > 4 && (
        <div className="px-1.5 pb-2">
          <input
            type="search"
            role="searchbox"
            aria-label="Найти организацию, кабинет или роль"
            placeholder="Найти организацию или роль…"
            value={workspaceSearch}
            onChange={(event) => setWorkspaceSearch(event.target.value)}
            className="h-10 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-xs text-txt-primary outline-none placeholder:text-txt-muted focus:border-dv-gold/60 focus:ring-2 focus:ring-dv-gold/10"
          />
        </div>
      )}
      <div className="space-y-1">
        {grouped.length === 0 ? (
          <div className="px-3 py-5 text-center text-xs text-txt-muted">Ничего не найдено. Проверьте название или роль.</div>
        ) : grouped.map((group) => (
          <div key={group.label}>
            {grouped.length > 1 && <p className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-txt-muted">{group.label}</p>}
            <div className="space-y-0.5">
              {group.items.map((ws) => {
                const WsIcon = TYPE_ICON[ws.scopeType] || Building2
                const active = current?.id === ws.id
                const loading = busyId === ws.id
                return (
                  <button
                    key={ws.id}
                    type="button"
                    disabled={!!busyId}
                    onClick={() => void pick(ws)}
                    data-workspace-id={ws.id}
                    data-workspace-scope={ws.scopeType}
                    data-workspace-role={ws.roleKey || ws.role || ''}
                    title={`${ws.name} · ${workspaceTypeLabel(ws)} · ${workspaceRoleLabel(ws)}`}
                    aria-current={active ? 'true' : undefined}
                    className={cn('w-full flex items-center gap-2.5 px-2.5 py-2 min-h-12 rounded-xl text-left border transition-[background-color,border-color,color] duration-150 disabled:opacity-60', active ? 'border-dv-gold/50 bg-dv-gold/10 text-txt-primary' : 'border-transparent text-txt-primary hover:border-bdr-subtle hover:bg-surface-2')}
                  >
                    <span className={cn('h-8 w-8 rounded-lg flex items-center justify-center shrink-0 border', active ? 'bg-dv-gold/15 border-dv-gold/30 text-dv-gold' : 'bg-surface-2 border-bdr-subtle text-txt-secondary')}><WsIcon size={15} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold truncate">{ws.name}</span>
                      <span className="block text-[10px] text-txt-muted truncate">{workspaceTypeLabel(ws)} · {workspaceRoleLabel(ws)}</span>
                    </span>
                    {loading ? <Loader2 size={15} className="animate-spin shrink-0 text-dv-gold" /> : active ? <Check size={15} className="shrink-0 text-dv-gold" /> : null}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>

      {branchWorkspace && (branchWorkspace.organizationId || branchWorkspace.scopeType === 'CLINIC') && (
        <div className="mt-1 border-t border-bdr-subtle pt-1.5">
          <button
            type="button"
            disabled={!!busyId}
            aria-expanded={branchListOpen}
            aria-controls="workspace-switcher-branches"
            onClick={() => { if (!pendingWorkspace) setBranchListOpen((value) => !value) }}
            aria-label={pendingWorkspace ? `Выберите филиал для ${pendingWorkspace.name}` : 'Филиалы'}
            className={cn("w-full flex items-center gap-2.5 px-2.5 py-2 min-h-11 rounded-xl text-left text-txt-primary hover:bg-surface-2 transition-colors disabled:opacity-60", pendingWorkspace && "cursor-default")}
          >
            <span className="h-7 w-7 rounded-lg flex items-center justify-center shrink-0 border bg-surface-2 border-bdr-subtle text-txt-secondary">
              <GitBranch size={14} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold">{pendingWorkspace ? 'Выберите филиал для входа' : 'Филиалы'}</span>
              <span className="block text-[10px] text-txt-muted truncate">
                {pendingWorkspace?.name || activeBranch?.name || current?.branchName || (current?.branchId ? 'Филиал выбран' : 'Филиал не выбран')}
              </span>
            </span>
            {branchListOpen && branchesLoading && <Loader2 size={13} className="animate-spin shrink-0 text-txt-muted" />}
            <ChevronDown size={14} className={cn('shrink-0 text-txt-muted transition-transform', branchListOpen && 'rotate-180')} />
          </button>
          <div
            id="workspace-switcher-branches"
            role="group"
            aria-label="Филиалы организации"
            hidden={!branchListOpen && !pendingWorkspace}
            className="mt-1 space-y-0.5"
          >
            {(branchListOpen || pendingWorkspace) && branchesLoading && branches.length === 0 && (
              <p role="status" className="px-3 py-2 text-xs text-txt-muted">Загрузка филиалов…</p>
            )}
            {(branchListOpen || pendingWorkspace) && !branchesLoading && branches.length === 0 && (
              <p className="px-3 py-2 text-xs text-txt-muted">{pendingWorkspace ? 'Нет действующих назначений. Обратитесь к администратору организации.' : 'Нет доступных филиалов'}</p>
            )}
            {branchListOpen && branches.map((branch) => {
              const active = branchWorkspace?.branchId === branch.id
              const loading = busyId === `branch:${branch.id}`
              return (
                <button key={branch.id} type="button" disabled={!!busyId} onClick={() => void pickBranch(branch)} aria-current={active ? 'true' : undefined}
                  className={cn('w-full flex items-center gap-2.5 px-2.5 py-2 min-h-11 rounded-xl text-left border transition-[background-color,border-color,color] duration-150 disabled:opacity-60', active ? 'border-dv-gold/50 bg-dv-gold/10 text-txt-primary' : 'border-transparent text-txt-primary hover:border-bdr-subtle hover:bg-surface-2')}>
                  <span className={cn('h-7 w-7 rounded-lg flex items-center justify-center shrink-0 border', active ? 'bg-dv-gold/15 border-dv-gold/30 text-dv-gold' : 'bg-surface-2 border-bdr-subtle text-txt-secondary')}><GitBranch size={14} /></span>
                  <span className="min-w-0 flex-1"><span className="block text-xs font-semibold truncate">{branch.name}</span>{branch.code && <span className="block text-[10px] text-txt-muted truncate">{branch.code}</span>}</span>
                  {loading ? <Loader2 size={14} className="animate-spin shrink-0 text-dv-gold" /> : active ? <Check size={14} className="shrink-0 text-dv-gold" /> : null}
                </button>
              )
            })}
          </div>
        </div>
      )}
      <button type="button" onClick={() => { setOpen(false); setBranchListOpen(false); setPendingWorkspace(null); navigate('/workspaces') }} className="mt-1 w-full flex items-center gap-2 px-2.5 py-2 min-h-11 rounded-xl border border-transparent text-xs font-medium text-txt-secondary hover:text-txt-primary hover:bg-surface-2 hover:border-bdr-subtle transition-colors"><Building2 size={14} />Все рабочие пространства</button>
    </div>,
    document.body,
  ) : null

  return (
    <div ref={rootRef} data-onboarding="workspace-switcher" className={cn('relative z-[60]', className)}>
      <button
        ref={buttonRef}
        type="button"
        data-testid="workspace-switcher-trigger"
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={() => {
        if (!open) {
          setWorkspaceSearch('')
          setBranchListOpen(false)
          updateMenuPosition()
        } else {
          setBranchListOpen(false)
          setPendingWorkspace(null)
        }
        setOpen((v) => !v)
      }}
        className={cn('group flex items-center gap-2 max-w-[9.5rem] xs:max-w-[11rem] sm:max-w-[18rem] lg:max-w-[20rem] min-h-12 px-2.5 py-1.5 rounded-xl', 'bg-surface-raised border border-bdr-strong text-txt-primary shadow-elev-1 hover:bg-surface-raised-hover hover:border-dv-gold/60 hover:shadow-elev-2 transition-[background-color,border-color,box-shadow] duration-150', open && 'border-dv-gold/70 shadow-elev-2')}
        aria-label={activeRoleLabel ? `Переключить рабочее пространство: ${current?.name || t('platform.workspace_choose', { defaultValue: 'Выберите рабочее пространство' })} — ${current ? workspaceTypeLabel(current) + ' — ' : ''}${activeRoleLabel}${current?.branchId ? ' — филиал выбран' : ''}` : 'Переключить рабочее пространство'}
        aria-describedby={current?.branchId && activeBranch ? 'workspace-switcher-branch-description' : undefined}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <span className="h-6 w-6 rounded-lg bg-dv-gold/12 border border-dv-gold/25 flex items-center justify-center shrink-0"><Icon size={13} className="text-dv-gold" /></span>
        <span className="min-w-0 text-left leading-tight">
          <span className="block text-xs font-semibold truncate">{current?.name || t('platform.workspace_choose', { defaultValue: 'Выберите рабочее пространство' })}</span>
          <span className="block text-[9px] font-medium text-txt-muted truncate">{current ? `${workspaceTypeLabel(current)} · ${activeRoleLabel}` : activeRoleLabel}</span>
          {current?.branchId && <span id="workspace-switcher-branch-description" className="block text-[9px] font-medium text-dv-gold truncate">{activeBranch ? `Филиал: ${activeBranch.name}` : 'Филиал выбран'}</span>}
        </span>
        <ChevronDown size={13} className={cn('shrink-0 text-txt-muted transition-transform', open && 'rotate-180')} />
      </button>
      {menu}
    </div>
  )
}

export default WorkspaceSwitcher
