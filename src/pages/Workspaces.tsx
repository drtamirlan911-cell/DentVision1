import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight, BriefcaseBusiness, Building2, Check, FlaskConical,
  GraduationCap, RefreshCw, Search, Store,
} from 'lucide-react'

import { Badge } from '@/components/ui/ds/Badge'
import { Button } from '@/components/ui/ds/Button'
import { Card, CardContent } from '@/components/ui/ds/Card'
import { EmptyState } from '@/components/ui/ds/EmptyState'
import { ListSkeleton } from '@/components/ui/ds/Skeleton'
import { PageHeader } from '@/components/ui/ds/StatCard'
import { useToast } from '@/components/ui/ds/Toast'
import { getWorkspaceHomeTarget } from '@/lib/workspaceNavigation'
import { filterWorkspaceContexts, resolveGlobalRoleLabel } from '@/lib/workspaceContext'
import { queryKeys } from '@/queries/keys'
import { useAuth, getRoleDisplayLabel, type WorkspaceContext } from '@/store/auth.store'
import * as api from '@/utils/api'

const TYPE_LABEL: Record<string, string> = {
  CLINIC: 'Стоматологическая клиника',
  DIAGNOSTIC_CENTER: 'Диагностический центр',
  LABORATORY: 'Лаборатория',
  SUPPLIER: 'Поставщик стоматологических товаров',
  SUPPLIER_COMPANY: 'Поставщик стоматологических товаров',
  LECTURER: 'Преподаватель',
  ACADEMY: 'Учебная академия',
  PARTNER: 'Партнёр',
  EMPLOYER: 'Работодатель',
}

const TYPE_ICON: Record<string, typeof Building2> = {
  CLINIC: Building2,
  DIAGNOSTIC_CENTER: FlaskConical,
  LABORATORY: FlaskConical,
  SUPPLIER: Store,
  SUPPLIER_COMPANY: Store,
  LECTURER: GraduationCap,
  ACADEMY: GraduationCap,
  PARTNER: Building2,
  EMPLOYER: BriefcaseBusiness,
}

const TYPE_GROUP: Record<string, string> = {
  CLINIC: 'Стоматологии',
  DIAGNOSTIC_CENTER: 'Диагностика и лаборатории',
  LABORATORY: 'Диагностика и лаборатории',
  SUPPLIER: 'Поставщики и партнёры',
  SUPPLIER_COMPANY: 'Поставщики и партнёры',
  PARTNER: 'Поставщики и партнёры',
  LECTURER: 'Обучение',
  ACADEMY: 'Обучение',
  EMPLOYER: 'Работа и найм',
}

function groupOrder(label: string): number {
  const order = ['Стоматологии', 'Диагностика и лаборатории', 'Поставщики и партнёры', 'Обучение', 'Работа и найм', 'Другие пространства']
  return order.indexOf(label) < 0 ? order.length : order.indexOf(label)
}

export default function Workspaces() {
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { user, isAuthenticated, activeWorkspace, switchWorkspace } = useAuth()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [search, setSearch] = useState('')

  const { data: workspaces = [], isLoading, isError, refetch } = useQuery<WorkspaceContext[]>({
    queryKey: ['workspaces', user?.id],
    queryFn: async () => {
      const response = await api.getMyContexts()
      return (response.contexts || []) as WorkspaceContext[]
    },
    enabled: isAuthenticated && Boolean(user),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  })

  const current = useMemo(
    () => activeWorkspace?.id
      ? workspaces.find((workspace) => workspace.id === activeWorkspace.id) || null
      : null,
    [workspaces, activeWorkspace?.id],
  )

  const filteredWorkspaces = useMemo(
    () => filterWorkspaceContexts(workspaces, search, (workspace) => [
      TYPE_LABEL[workspace.scopeType],
      TYPE_GROUP[workspace.scopeType],
    ]),
    [workspaces, search],
  )

  const grouped = useMemo(() => {
    const groups = new Map<string, WorkspaceContext[]>()
    for (const workspace of filteredWorkspaces) {
      const group = TYPE_GROUP[workspace.scopeType] || 'Другие пространства'
      groups.set(group, [...(groups.get(group) || []), workspace])
    }
    return Array.from(groups.entries())
      .sort(([left], [right]) => groupOrder(left) - groupOrder(right))
      .map(([label, items]) => ({ label, items: [...items].sort((a, b) => a.name.localeCompare(b.name, 'ru')) }))
  }, [filteredWorkspaces])

  const openWorkspace = async (workspace: WorkspaceContext) => {
    const home = getWorkspaceHomeTarget({
      scopeType: workspace.scopeType,
      roleKey: workspace.roleKey || workspace.role,
    })
    if (!home) {
      toast.error('Для этого рабочего пространства пока не настроен основной маршрут')
      return
    }

    if (busyId) return
    if (current?.id === workspace.id) {
      navigate(home.path)
      return
    }

    setBusyId(workspace.id)
    try {
      const switched = await switchWorkspace(workspace)
      if (!switched) return

      await queryClient.invalidateQueries({ queryKey: ['workspaces', user?.id] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.appointments })
      void queryClient.invalidateQueries({ queryKey: queryKeys.patients })
      void queryClient.invalidateQueries({ queryKey: queryKeys.receipts })
      void queryClient.invalidateQueries({ queryKey: queryKeys.waitingList })
      void queryClient.invalidateQueries({ queryKey: queryKeys.chairs })

      toast.success(`Открыто рабочее пространство: ${workspace.name}`)
      navigate(home.path)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось переключить рабочее пространство')
    } finally {
      setBusyId(null)
    }
  }

  if (!isAuthenticated) {
    return <EmptyState
      icon={<Building2 size={28} />}
      title="Войдите в DentVision"
      description="После входа здесь появятся все организации, в которых у вас есть рабочий доступ."
      action={<Button onClick={() => navigate('/login')}>Войти</Button>}
    />
  }

  return (
    <main className="mx-auto max-w-5xl space-y-5 p-4 md:p-6">
      <PageHeader
        title="Рабочие пространства"
        subtitle="Все организации, роли и кабинеты, к которым у вас есть доступ"
        icon={<Building2 size={21} />}
        actions={(
          <Button variant="secondary" className="min-h-11" onClick={() => void refetch()} disabled={isLoading}>
            <RefreshCw size={14} /> Обновить
          </Button>
        )}
      />

      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 p-4">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-dv-gold/10 text-dv-gold">
            <Building2 size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-txt-primary">Один аккаунт — несколько рабочих мест</p>
            <p className="mt-1 text-xs text-txt-muted">
              Выберите организацию, чтобы открыть её кабинет. Доступ и права определяются вашей ролью в этой организации.
            </p>
          </div>
          <Badge variant="outline">{workspaces.length} {workspaces.length === 1 ? 'пространство' : 'пространств'}</Badge>
        </CardContent>
      </Card>

      {isError && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <p className="text-sm text-error">Не удалось загрузить рабочие пространства.</p>
            <Button variant="secondary" size="sm" onClick={() => void refetch()}>Повторить</Button>
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <ListSkeleton count={4} />
      ) : workspaces.length === 0 ? (
        <EmptyState
          icon={<Building2 size={28} />}
          title="Рабочих пространств пока нет"
          description="Создайте организацию или примите приглашение. Когда вы получите доступ, кабинет появится здесь."
          action={<Button onClick={() => navigate('/onboarding')}>Создать или присоединиться</Button>}
        />
      ) : (
        <div className="space-y-5">
          <div className="max-w-2xl">
            <div className="relative">
              <Search size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-txt-muted" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Поиск по организации, роли или филиалу"
                aria-label="Поиск рабочего пространства"
                className="h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 pl-10 pr-10 text-sm text-txt-primary outline-none transition focus:border-dv-gold focus:ring-2 focus:ring-dv-gold/15"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Очистить поиск"
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-lg text-txt-muted hover:bg-surface-2 hover:text-txt-primary"
                >
                  ×
                </button>
              )}
            </div>
            <p className="mt-2 text-xs text-txt-muted">
              {search.trim()
                ? `Найдено: ${filteredWorkspaces.length} из ${workspaces.length}`
                : 'Можно искать по названию, типу организации, роли или ID филиала.'}
            </p>
          </div>
          {filteredWorkspaces.length === 0 ? (
            <EmptyState
              icon={<Search size={28} />}
              title="Рабочее пространство не найдено"
              description="Измените запрос или очистите поиск, чтобы увидеть все доступные организации."
              action={<Button variant="secondary" onClick={() => setSearch('')}>Очистить поиск</Button>}
            />
          ) : (
            <div className="space-y-6">
              {grouped.map((group) => (
            <section key={group.label} className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-txt-primary">{group.label}</h2>
                <span className="text-xs text-txt-muted">{group.items.length}</span>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {group.items.map((workspace) => {
                  const active = current?.id === workspace.id
                  const Icon = TYPE_ICON[workspace.scopeType] || Building2
                  const loading = busyId === workspace.id
                  return (
                    <Card key={workspace.id} className={active ? 'border-dv-gold/50 bg-dv-gold/[0.035]' : undefined}>
                      <CardContent className="flex h-full flex-col gap-3 p-4">
                        <div className="flex items-start gap-3">
                          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-bdr-subtle bg-surface-2 text-txt-secondary">
                            <Icon size={18} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-txt-primary">{workspace.name}</p>
                            <p className="mt-1 text-xs text-txt-muted">{TYPE_LABEL[workspace.scopeType] || 'Рабочая организация'}</p>
                            <p className="mt-1 text-xs text-txt-secondary">{workspace.roleLabel || resolveGlobalRoleLabel([workspace.roleKey || workspace.role], getRoleDisplayLabel)}</p>
                          </div>
                          {active && <Badge variant="success"><Check size={11} className="mr-1 inline" />Текущий кабинет</Badge>}
                        </div>
                        <div className="mt-auto flex items-center justify-between gap-2 border-t border-bdr-subtle pt-3">
                          <span className="text-[11px] text-txt-muted">
                            {workspace.branchId ? 'Доступ с учётом выбранного филиала' : 'Организационный доступ'}
                          </span>
                          <Button
                            size="sm"
                            className="min-h-10"
                            variant={active ? 'secondary' : 'primary'}
                            loading={loading}
                            disabled={Boolean(busyId) && !loading}
                            onClick={() => void openWorkspace(workspace)}
                          >
                            {active ? 'Открыть кабинет' : 'Перейти'} <ArrowRight size={13} />
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  )
                })}
              </div>
            </section>
              ))}
            </div>
          )}
        </div>
      )}
    </main>
  )
}
