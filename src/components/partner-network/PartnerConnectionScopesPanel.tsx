import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, GitPullRequest, Send, XCircle } from 'lucide-react'
import { Badge } from '@/components/ui/ds/Badge'
import * as api from '@/utils/api'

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

export function PartnerConnectionScopesPanel({ connection, organizationId }: { connection: any; organizationId: string }) {
  const queryClient = useQueryClient()
  const [expanded, setExpanded] = useState(false)
  const [clinicBranchId, setClinicBranchId] = useState('')
  const [partnerWorkLocationId, setPartnerWorkLocationId] = useState('')
  const [serviceCategory, setServiceCategory] = useState('')
  const [notice, setNotice] = useState('')

  const optionsQuery = useQuery({
    queryKey: ['partner-network', 'scope-options', connection.id, organizationId],
    queryFn: () => api.getPartnerConnectionScopeOptions(connection.id, organizationId),
    enabled: Boolean(expanded && connection.id && organizationId),
    staleTime: 30_000,
  })
  const options = optionsQuery.data || { clinicBranches: [], partnerLocations: [] }
  const selectedLocation = useMemo(
    () => (options.partnerLocations || []).find((item: any) => item.id === partnerWorkLocationId),
    [options.partnerLocations, partnerWorkLocationId],
  )
  const categories = useMemo(() => Array.from(new Set(
    (selectedLocation?.services || []).map((service: any) => String(service.category || service.vertical)).filter(Boolean),
  )), [selectedLocation])
  const pendingProposal = useMemo(
    () => (connection.scopeProposals || []).find((proposal: any) => proposal.status === 'PENDING'),
    [connection.scopeProposals],
  )
  const canManage = connection.status === 'ACTIVE' || connection.status === 'PAUSED'

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['partner-network', 'connections'] })
    queryClient.invalidateQueries({ queryKey: ['partner-network', 'scope-options', connection.id] })
  }
  const proposeMutation = useMutation({
    mutationFn: () => api.proposePartnerConnectionScopes(connection.id, organizationId, [{
      clinicBranchId,
      partnerWorkLocationId,
      serviceCategories: [serviceCategory],
    }]),
    onSuccess: () => {
      setNotice('Область сотрудничества отправлена второй стороне. Доступ включится только после её подтверждения.')
      refresh()
    },
    onError: (error: any) => setNotice(error?.message || 'Не удалось отправить область на согласование.'),
  })
  const decisionMutation = useMutation({
    mutationFn: (decision: 'APPROVE' | 'REJECT') => api.decidePartnerConnectionScopeProposal(connection.id, pendingProposal.id, organizationId, decision),
    onSuccess: (_data, decision) => {
      setNotice(decision === 'APPROVE' ? 'Области сотрудничества подтверждены обеими сторонами.' : 'Предложение областей отклонено.')
      refresh()
    },
    onError: (error: any) => setNotice(error?.message || 'Не удалось обработать согласование областей.'),
  })

  const canPropose = canManage
    && !pendingProposal
    && Boolean(clinicBranchId && partnerWorkLocationId && serviceCategory)
    && !proposeMutation.isPending

  return (
    <div className="mt-3 rounded-lg border border-bdr-subtle">
      <button type="button" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded} className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left">
        <span className="inline-flex items-center gap-2 text-sm font-medium text-txt-primary"><GitPullRequest size={15} />Филиалы и услуги в сотрудничестве</span>
        <span className="text-xs text-txt-muted">{connection.scopes?.length || 0} согласовано · {expanded ? 'Свернуть' : 'Настроить'}</span>
      </button>
      {expanded && (
        <div className="space-y-3 border-t border-bdr-subtle p-3">
          <div>
            <p className="text-xs text-txt-muted">
              Новые направления разрешены только по согласованным филиалу клиники, рабочей точке партнёра и категории услуги. Изменение отправляется второй стороне на подтверждение.
            </p>
          </div>
          {(connection.scopes || []).length > 0 ? (
            <div className="space-y-2">
              {(connection.scopes || []).map((scope: any, index: number) => (
                <div key={scope.id} className="rounded-lg bg-surface-2 p-2 text-xs text-txt-muted">
                  <p className="font-medium text-txt-primary">Область {index + 1}</p>
                  <p>Филиал клиники: {options.clinicBranches?.find((item: any) => item.id === scope.clinicBranchId)?.name || (scope.clinicBranchId ? 'Выбранный филиал' : 'Все филиалы клиники')}</p>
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
                Инициатор: {pendingProposal.proposedByOrganizationId === organizationId ? 'Ваша организация' : 'Вторая сторона'} ·
                {' '}{new Date(pendingProposal.requestedAt).toLocaleDateString('ru-RU')}
              </p>
              <div className="text-xs text-txt-muted">
                {(pendingProposal.scopeSnapshot || []).map((scope: any, index: number) => (
                  <p key={index}>Филиал: {options.clinicBranches?.find((item: any) => item.id === scope.clinicBranchId)?.name || 'Все'} ·
                    {' '}Точка: {options.partnerLocations?.find((item: any) => item.id === scope.partnerWorkLocationId)?.name || 'Все'} ·
                    {' '}Категории: {(scope.serviceCategories || []).join(', ') || 'Все'}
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
            <div className="space-y-2 rounded-lg border border-dashed border-bdr-subtle p-3">
              <p className="text-sm font-semibold text-txt-primary">{connection.scopes?.length ? 'Предложить новую область' : 'Настроить первую область сотрудничества'}</p>
              {optionsQuery.isLoading && <p className="text-xs text-txt-muted">Загрузка филиалов и услуг…</p>}
              {optionsQuery.isError && <p className="text-xs text-red-400">Не удалось загрузить варианты сотрудничества.</p>}
              <label className="block space-y-1 text-xs text-txt-muted">
                <span>Филиал клиники</span>
                <select value={clinicBranchId} onChange={(event) => setClinicBranchId(event.target.value)} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary">
                  <option value="">Выберите филиал клиники</option>
                  {(options.clinicBranches || []).map((item: any) => <option key={item.id} value={item.id}>{item.name}{item.city ? ' · ' + item.city : ''}</option>)}
                </select>
              </label>
              <label className="block space-y-1 text-xs text-txt-muted">
                <span>Рабочая точка партнёра</span>
                <select value={partnerWorkLocationId} onChange={(event) => { setPartnerWorkLocationId(event.target.value); setServiceCategory('') }} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary">
                  <option value="">Выберите опубликованную точку</option>
                  {(options.partnerLocations || []).map((item: any) => <option key={item.id} value={item.id}>{item.name}{item.city ? ' · ' + item.city : ''}</option>)}
                </select>
              </label>
              <label className="block space-y-1 text-xs text-txt-muted">
                <span>Категория услуг</span>
                <select value={serviceCategory} onChange={(event) => setServiceCategory(event.target.value)} disabled={!categories.length} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary disabled:opacity-40">
                  <option value="">Выберите категорию</option>
                  {categories.map((item: any) => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
              <button type="button" disabled={!canPropose || optionsQuery.isLoading || optionsQuery.isError} onClick={() => proposeMutation.mutate()} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-dv-gold px-3 text-xs font-semibold text-black disabled:opacity-40">
                <Send size={14} />{proposeMutation.isPending ? 'Отправка…' : 'Отправить второй стороне'}
              </button>
            </div>
          )}
          {notice && <p role="status" className="text-xs text-txt-muted">{notice}</p>}
        </div>
      )}
    </div>
  )
}

export default PartnerConnectionScopesPanel
