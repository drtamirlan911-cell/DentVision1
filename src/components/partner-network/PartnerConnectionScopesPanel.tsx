import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, GitPullRequest, Plus, Send, Trash2, XCircle } from 'lucide-react'
import { Badge } from '@/components/ui/ds/Badge'
import * as api from '@/utils/api'

type DraftScope = {
  clinicBranchId: string;
  partnerWorkLocationId: string;
  serviceCategory: string;
}

const PROPOSAL_STATUS: Record<string, { label: string; variant: 'default' | 'success' | 'warning' | 'error' }> = {
  PENDING: { label: 'Ожидает согласования', variant: 'warning' },
  APPROVED: { label: 'Согласовано', variant: 'success' },
  REJECTED: { label: 'Отклонено', variant: 'error' },
  SUPERSEDED: { label: 'Заменено', variant: 'default' },
}

function proposalStatus(status: string) {
  const item = PROPOSAL_STATUS[status] || PROPOSAL_STATUS.PENDING
  return <Badge variant={item.variant}>{item.label}</Badge>
}

function emptyScope(): DraftScope {
  return { clinicBranchId: '', partnerWorkLocationId: '', serviceCategory: '' }
}

export function PartnerConnectionScopesPanel({ connection, organizationId }: { connection: any; organizationId: string }) {
  const queryClient = useQueryClient()
  const [expanded, setExpanded] = useState(false)
  const [draftScopes, setDraftScopes] = useState<DraftScope[]>([emptyScope()])
  const [notice, setNotice] = useState('')

  const optionsQuery = useQuery({
    queryKey: ['partner-network', 'scope-options', connection.id, organizationId],
    queryFn: () => api.getPartnerConnectionScopeOptions(connection.id, organizationId),
    enabled: Boolean(expanded && connection.id && organizationId),
    staleTime: 30_000,
  })
  const options = optionsQuery.data || { clinicBranches: [], partnerLocations: [] }
  const pendingProposal = useMemo(
    () => (connection.scopeProposals || []).find((proposal: any) => proposal.status === 'PENDING'),
    [connection.scopeProposals],
  )
  const canManage = connection.status === 'ACTIVE' || connection.status === 'PAUSED'

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['partner-network', 'connections'] })
    queryClient.invalidateQueries({ queryKey: ['partner-network', 'scope-options', connection.id] })
  }
  const scopeKeys = draftScopes.map((scope) => [
    scope.clinicBranchId,
    scope.partnerWorkLocationId,
    scope.serviceCategory,
  ].join('|'))
  const hasDuplicates = new Set(scopeKeys).size !== scopeKeys.length
  const canPropose = canManage
    && !pendingProposal
    && draftScopes.length > 0
    && draftScopes.length <= 100
    && draftScopes.every((scope) => scope.clinicBranchId && scope.partnerWorkLocationId && scope.serviceCategory)
    && !hasDuplicates

  const proposeMutation = useMutation({
    mutationFn: () => api.proposePartnerConnectionScopes(connection.id, organizationId, draftScopes.map((scope) => ({
      clinicBranchId: scope.clinicBranchId,
      partnerWorkLocationId: scope.partnerWorkLocationId,
      serviceCategories: [scope.serviceCategory],
    }))),
    onSuccess: () => {
      setNotice('Области сотрудничества отправлены второй стороне. Доступ включится после подтверждения.')
      refresh()
    },
    onError: (error: any) => setNotice(error?.message || 'Не удалось отправить области на согласование.'),
  })
  const decisionMutation = useMutation({
    mutationFn: (decision: 'APPROVE' | 'REJECT') => api.decidePartnerConnectionScopeProposal(connection.id, pendingProposal.id, organizationId, decision),
    onSuccess: (_data, decision) => {
      setNotice(decision === 'APPROVE' ? 'Области сотрудничества подтверждены обеими сторонами.' : 'Предложение областей отклонено.')
      refresh()
    },
    onError: (error: any) => setNotice(error?.message || 'Не удалось обработать согласование областей.'),
  })

  return (
    <div className="mt-3 rounded-lg border border-bdr-subtle">
      <button type="button" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded} className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left">
        <span className="inline-flex items-center gap-2 text-sm font-medium text-txt-primary"><GitPullRequest size={15} />Филиалы и услуги в сотрудничестве</span>
        <span className="text-xs text-txt-muted">{connection.scopes?.length || 0} согласовано · {expanded ? 'Свернуть' : 'Настроить'}</span>
      </button>
      {expanded && (
        <div className="space-y-3 border-t border-bdr-subtle p-3">
          <p className="text-xs text-txt-muted">
            Новые направления разрешены только по согласованным филиалам клиники, рабочим точкам партнёра и категориям услуг. Предложение может включать несколько сочетаний.
          </p>

          {(connection.scopes || []).length > 0 ? (
            <div className="space-y-2">
              {(connection.scopes || []).map((scope: any, index: number) => (
                <div key={scope.id} className="rounded-lg bg-surface-2 p-2 text-xs text-txt-muted">
                  <p className="font-medium text-txt-primary">Область {index + 1}</p>
                  <p>Филиал клиники: {options.clinicBranches?.find((item: any) => item.id === scope.clinicBranchId)?.name || (scope.clinicBranchId ? 'Выбранный филиал' : 'Все филиалы')}</p>
                  <p>Рабочая точка: {options.partnerLocations?.find((item: any) => item.id === scope.partnerWorkLocationId)?.name || (scope.partnerWorkLocationId ? 'Выбранная точка' : 'Все опубликованные точки')}</p>
                  <p>Категории: {(scope.serviceCategories || []).length ? scope.serviceCategories.join(', ') : 'Все услуги'}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-bdr-subtle p-3 text-xs text-amber-400">Области ещё не согласованы. Новые направления этому партнёру пока заблокированы.</p>
          )}

          {pendingProposal && (
            <div className="space-y-2 rounded-lg border border-bdr-subtle p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-txt-primary">Предложение изменения областей</p>
                {proposalStatus(pendingProposal.status)}
              </div>
              <p className="text-xs text-txt-muted">
                Инициатор: {pendingProposal.proposedByOrganizationId === organizationId ? 'Ваша организация' : 'Вторая сторона'} · {new Date(pendingProposal.requestedAt).toLocaleDateString('ru-RU')}
              </p>
              <div className="space-y-1 text-xs text-txt-muted">
                {(pendingProposal.scopeSnapshot || []).map((scope: any, index: number) => (
                  <p key={index}>
                    {options.clinicBranches?.find((item: any) => item.id === scope.clinicBranchId)?.name || 'Филиал клиники'} ·
                    {' '}{options.partnerLocations?.find((item: any) => item.id === scope.partnerWorkLocationId)?.name || 'Точка партнёра'} ·
                    {' '}{(scope.serviceCategories || []).join(', ') || 'Все услуги'}
                  </p>
                ))}
              </div>
              {pendingProposal.proposedByOrganizationId !== organizationId && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={decisionMutation.isPending} onClick={() => decisionMutation.mutate('APPROVE')} className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-dv-gold px-3 text-xs font-semibold text-black disabled:opacity-40">
                    <CheckCircle2 size={14} />Подтвердить
                  </button>
                  <button type="button" disabled={decisionMutation.isPending} onClick={() => decisionMutation.mutate('REJECT')} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-bdr-subtle px-3 text-xs text-txt-primary disabled:opacity-40">
                    <XCircle size={14} />Отклонить
                  </button>
                </div>
              )}
            </div>
          )}

          {canManage && !pendingProposal && (
            <div className="space-y-3 rounded-lg border border-dashed border-bdr-subtle p-3">
              <div>
                <p className="text-sm font-semibold text-txt-primary">{connection.scopes?.length ? 'Предложить новую конфигурацию областей' : 'Настроить первые области сотрудничества'}</p>
                <p className="mt-1 text-xs text-txt-muted">Выберите только те филиалы, точки и типы услуг, с которыми действительно планируется работа.</p>
              </div>
              {optionsQuery.isLoading && <p className="text-xs text-txt-muted">Загрузка филиалов и услуг…</p>}
              {optionsQuery.isError && <p className="text-xs text-red-400">Не удалось загрузить варианты сотрудничества.</p>}
              {draftScopes.map((scope, index) => {
                const location = (options.partnerLocations || []).find((item: any) => item.id === scope.partnerWorkLocationId)
                const categories: string[] = [...new Set<string>(
                  (Array.isArray(location?.services) ? location.services : [])
                    .map((service: any) => String(service.category || service.vertical || ''))
                    .filter((category: string) => category.length > 0),
                )]
                return (
                  <div key={index} className="space-y-2 rounded-lg bg-surface-2 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-txt-primary">Сочетание {index + 1}</p>
                      <button type="button" disabled={draftScopes.length === 1} onClick={() => setDraftScopes((current) => current.filter((_item, itemIndex) => itemIndex !== index))} className="inline-flex min-h-8 items-center gap-1 rounded-md border border-bdr-subtle px-2 text-xs text-txt-muted disabled:opacity-30">
                        <Trash2 size={13} />Удалить
                      </button>
                    </div>
                    <label className="block space-y-1 text-xs text-txt-muted">
                      <span>Филиал клиники</span>
                      <select value={scope.clinicBranchId} onChange={(event) => setDraftScopes((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, clinicBranchId: event.target.value } : item))} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary">
                        <option value="">Выберите филиал</option>
                        {(options.clinicBranches || []).map((item: any) => <option key={item.id} value={item.id}>{item.name}{item.city ? ' · ' + item.city : ''}</option>)}
                      </select>
                    </label>
                    <label className="block space-y-1 text-xs text-txt-muted">
                      <span>Рабочая точка партнёра</span>
                      <select value={scope.partnerWorkLocationId} onChange={(event) => setDraftScopes((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, partnerWorkLocationId: event.target.value, serviceCategory: '' } : item))} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary">
                        <option value="">Выберите опубликованную точку</option>
                        {(options.partnerLocations || []).map((item: any) => <option key={item.id} value={item.id}>{item.name}{item.city ? ' · ' + item.city : ''}</option>)}
                      </select>
                    </label>
                    <label className="block space-y-1 text-xs text-txt-muted">
                      <span>Категория услуг</span>
                      <select value={scope.serviceCategory} onChange={(event) => setDraftScopes((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, serviceCategory: event.target.value } : item))} disabled={!categories.length} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary disabled:opacity-40">
                        <option value="">Выберите категорию</option>
                        {categories.map((item: string) => <option key={item} value={item}>{item}</option>)}
                      </select>
                    </label>
                  </div>
                )
              })}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" disabled={draftScopes.length >= 100} onClick={() => setDraftScopes((current) => [...current, emptyScope()])} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-bdr-subtle px-3 text-xs text-txt-primary disabled:opacity-40">
                  <Plus size={14} />Добавить сочетание
                </button>
                <button type="button" disabled={!canPropose || optionsQuery.isLoading || optionsQuery.isError || proposeMutation.isPending} onClick={() => proposeMutation.mutate()} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-dv-gold px-3 text-xs font-semibold text-black disabled:opacity-40">
                  <Send size={14} />{proposeMutation.isPending ? 'Отправка…' : 'Отправить второй стороне'}
                </button>
              </div>
              {hasDuplicates && <p className="text-xs text-red-400">Одинаковые сочетания нельзя добавлять дважды.</p>}
            </div>
          )}
          {notice && <p role="status" className="text-xs text-txt-muted">{notice}</p>}
        </div>
      )}
    </div>
  )
}

export default PartnerConnectionScopesPanel
