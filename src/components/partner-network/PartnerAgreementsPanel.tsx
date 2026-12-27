import { useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, FileSignature, Plus, Send, XCircle } from 'lucide-react'
import { Badge } from '@/components/ui/ds/Badge'
import { ConfirmModal } from '@/components/ui/ds/Modal'
import * as api from '@/utils/api'

const AGREEMENT_STATUS: Record<string, { label: string; variant: 'default' | 'success' | 'warning' | 'error' }> = {
  DRAFT: { label: 'Проект', variant: 'default' },
  PENDING_COUNTERPART: { label: 'На согласовании', variant: 'warning' },
  ACTIVE: { label: 'Условия согласованы', variant: 'success' },
  SUPERSEDED: { label: 'Заменено новой версией', variant: 'default' },
  REJECTED: { label: 'Отклонено', variant: 'error' },
  CANCELLED: { label: 'Отменено', variant: 'default' },
}

const CYCLE_LABELS: Record<string, string> = {
  ON_COMPLETION: 'После выполнения',
  WEEKLY: 'Еженедельно',
  MONTHLY: 'Ежемесячно',
}

const FULFILLMENT_LABELS: Record<string, string> = {
  PICKUP: 'Самовывоз / приём на точке',
  PARTNER_DELIVERY: 'Доставка партнёром',
  CLINIC_COURIER: 'Курьер клиники',
  COURIER: 'Курьерская служба',
}

function parsePercentToBps(value: string): number | null {
  const normalized = value.trim().replace(',', '.')
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(normalized)
  if (!match) return null
  const result = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'))
  return result <= 10000 ? result : null
}

function commissionLabel(bps: number): string {
  const whole = Math.floor(bps / 100)
  const fraction = String(bps % 100).padStart(2, '0').replace(/0+$/, '')
  return fraction ? whole + ',' + fraction + '%' : whole + '%'
}

function formatAgreementTerms(terms: any): string[] {
  return [
    'Комиссия: ' + commissionLabel(Number(terms?.commissionBps || 0)),
    'Оплата: ' + String(terms?.paymentTermDays ?? 0) + ' дн.',
    'Расчёты: ' + (CYCLE_LABELS[terms?.settlementCycle] || terms?.settlementCycle || '—'),
    'Передача: ' + (FULFILLMENT_LABELS[terms?.fulfillmentMethod] || terms?.fulfillmentMethod || '—'),
  ]
}

export function PartnerAgreementsPanel({ connection, organizationId }: { connection: any; organizationId: string }) {
  const queryClient = useQueryClient()
  const [expanded, setExpanded] = useState(false)
  const [showDraftForm, setShowDraftForm] = useState(false)
  const [commissionPercent, setCommissionPercent] = useState('0')
  const [paymentTermDays, setPaymentTermDays] = useState('0')
  const [settlementCycle, setSettlementCycle] = useState('ON_COMPLETION')
  const [fulfillmentMethod, setFulfillmentMethod] = useState('PICKUP')
  const [notes, setNotes] = useState('')
  const [notice, setNotice] = useState('')
  const [cancelAgreementId, setCancelAgreementId] = useState<string | null>(null)

  const agreements = useMemo(() => connection.agreements || [], [connection.agreements])
  const canManage = connection.permissions?.canManageAgreements === true
  const canReadTerms = connection.permissions?.canReadAgreementTerms === true
  const pending = useMemo(
    () => agreements.find((item: any) => item.status === 'PENDING_COUNTERPART'),
    [agreements],
  )
  const bps = parsePercentToBps(commissionPercent)
  const days = Number(paymentTermDays)
  const canCreate = canManage && connection.status === 'ACTIVE'
    && bps !== null
    && Number.isSafeInteger(days)
    && days >= 0
    && days <= 365
    && notes.length <= 3000

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['partner-network', 'connections'] })
  const createMutation = useMutation({
    mutationFn: () => api.createPartnerAgreement(connection.id, organizationId, {
      currency: 'KZT',
      commissionBps: bps,
      paymentTermDays: days,
      settlementCycle,
      fulfillmentMethod,
      notes: notes.trim() || null,
    }),
    onSuccess: () => {
      setNotice('Проект соглашения создан. Отправьте его второй стороне на согласование.')
      setExpanded(false)
      setNotes('')
      refresh()
    },
    onError: (error: any) => setNotice(error?.message || 'Не удалось создать проект соглашения.'),
  })
  const submitMutation = useMutation({
    mutationFn: (agreementId: string) => api.submitPartnerAgreement(connection.id, agreementId, organizationId),
    onSuccess: () => { setNotice('Соглашение отправлено второй стороне.'); refresh() },
    onError: (error: any) => setNotice(error?.message || 'Не удалось отправить соглашение.'),
  })
  const decisionMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'ACCEPT' | 'REJECT' }) =>
      api.decidePartnerAgreement(connection.id, id, organizationId, decision),
    onSuccess: (_data, variables) => {
      setNotice(variables.decision === 'ACCEPT' ? 'Операционные коммерческие условия согласованы и сохранены в платформе. Это не заменяет отдельный юридический договор и ЭЦП.' : 'Коммерческие условия отклонены.')
      refresh()
    },
    onError: (error: any) => setNotice(error?.message || 'Не удалось обработать соглашение.'),
  })
  const cancelMutation = useMutation({
    mutationFn: (agreementId: string) => api.cancelPartnerAgreement(connection.id, agreementId, organizationId),
    onSuccess: () => { setNotice('Проект соглашения отменён.'); refresh() },
    onError: (error: any) => setNotice(error?.message || 'Не удалось отменить проект.'),
  })

  return (
    <div className="mt-3 rounded-lg border border-bdr-subtle">
      <button type="button" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded} className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left">
        <span className="inline-flex items-center gap-2 text-sm font-medium text-txt-primary"><FileSignature size={15} />Коммерческие соглашения</span>
        <span className="text-xs text-txt-muted">{agreements.length} верс. · {expanded ? 'Свернуть' : 'Открыть'}</span>
      </button>
      {expanded && (
        <div className="space-y-3 border-t border-bdr-subtle p-3">
          <p className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs leading-5 text-txt-muted">
            Здесь согласуются операционные параметры сотрудничества: комиссия, сроки оплаты, расчёты, цены услуг и доставка. Подтверждение в интерфейсе фиксирует решение пользователей в системе, но не заменяет отдельный юридический договор, проверку полномочий подписанта или ЭЦП НУЦ РК.
          </p>
          {agreements.length === 0 && <p className="text-xs text-txt-muted">Соглашений пока нет. Первое предложение может создать любая сторона активного сотрудничества.</p>}
          {agreements.map((agreement: any) => {
            const status = AGREEMENT_STATUS[agreement.status] || AGREEMENT_STATUS.DRAFT
            const own = agreement.createdByOrganizationId === organizationId
            return (
              <div key={agreement.id} className="rounded-lg bg-surface-2 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-txt-primary">Соглашение v{agreement.version}</span>
                  <Badge variant={status.variant}>{status.label}</Badge>
                </div>
                {canReadTerms && agreement.terms ? (
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-txt-muted">
                    {formatAgreementTerms(agreement.terms).map((line) => <span key={line}>{line}</span>)}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-txt-muted">Коммерческие условия доступны пользователям с правом billing.read.</p>
                )}
                {canReadTerms && agreement.terms?.standardTurnaroundValue != null && (
                  <p className="mt-1 text-xs text-txt-muted">Стандартный срок: {agreement.terms.standardTurnaroundValue} {agreement.terms.standardTurnaroundUnit === 'DAYS' ? 'дн.' : agreement.terms.standardTurnaroundUnit === 'HOURS' ? 'ч.' : 'мин.'}</p>
                )}
                {canReadTerms && agreement.terms?.notes && <p className="mt-2 whitespace-pre-wrap text-xs text-txt-muted">{agreement.terms.notes}</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                  {agreement.status === 'DRAFT' && own && canManage && (
                    <button type="button" disabled={submitMutation.isPending} onClick={() => submitMutation.mutate(agreement.id)} className="inline-flex min-h-8 items-center gap-1 rounded-md bg-dv-gold px-3 text-xs font-semibold text-black disabled:opacity-40">
                      <Send size={13} />Отправить на согласование
                    </button>
                  )}
                  {agreement.status === 'PENDING_COUNTERPART' && !own && canManage && (
                    <>
                      <button type="button" disabled={decisionMutation.isPending} onClick={() => decisionMutation.mutate({ id: agreement.id, decision: 'ACCEPT' })} className="inline-flex min-h-8 items-center gap-1 rounded-md bg-dv-gold px-3 text-xs font-semibold text-black disabled:opacity-40">
                        <CheckCircle2 size={13} />Принять условия
                      </button>
                      <button type="button" disabled={decisionMutation.isPending} onClick={() => decisionMutation.mutate({ id: agreement.id, decision: 'REJECT' })} className="inline-flex min-h-8 items-center gap-1 rounded-md border border-bdr-subtle px-3 text-xs text-txt-primary disabled:opacity-40">
                        <XCircle size={13} />Отклонить
                      </button>
                    </>
                  )}
                  {['DRAFT', 'PENDING_COUNTERPART'].includes(agreement.status) && own && canManage && (
                    <button type="button" disabled={cancelMutation.isPending} onClick={() => setCancelAgreementId(agreement.id)} className="inline-flex min-h-8 items-center gap-1 rounded-md border border-bdr-subtle px-3 text-xs text-red-400 disabled:opacity-40">
                      <XCircle size={13} />Отменить проект
                    </button>
                  )}
                </div>
              </div>
            )
          })}

          {canManage && connection.status === 'ACTIVE' && !pending && (
            <div className="space-y-2 rounded-lg border border-dashed border-bdr-subtle p-3">
              {!showDraftForm && (
                <button type="button" onClick={() => setShowDraftForm(true)} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-bdr-subtle px-3 text-xs font-medium text-txt-primary">
                  <Plus size={14} />Создать новую версию условий
                </button>
              )}
              {showDraftForm && (
                <div className="space-y-2">
                  <h4 className="text-sm font-semibold text-txt-primary">Новая версия соглашения</h4>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="space-y-1 text-xs text-txt-muted">
                      <span>Комиссия платформы, %</span>
                      <input value={commissionPercent} onChange={(event) => setCommissionPercent(event.target.value)} inputMode="decimal" placeholder="0" className="min-h-9 w-full rounded-md border border-bdr-subtle bg-surface-1 px-2 text-sm text-txt-primary" />
                    </label>
                    <label className="space-y-1 text-xs text-txt-muted">
                      <span>Отсрочка оплаты, дни</span>
                      <input value={paymentTermDays} onChange={(event) => setPaymentTermDays(event.target.value)} inputMode="numeric" placeholder="0" className="min-h-9 w-full rounded-md border border-bdr-subtle bg-surface-1 px-2 text-sm text-txt-primary" />
                    </label>
                    <label className="space-y-1 text-xs text-txt-muted">
                      <span>Цикл расчётов</span>
                      <select value={settlementCycle} onChange={(event) => setSettlementCycle(event.target.value)} className="min-h-9 w-full rounded-md border border-bdr-subtle bg-surface-1 px-2 text-sm text-txt-primary">
                        <option value="ON_COMPLETION">После выполнения</option>
                        <option value="WEEKLY">Еженедельно</option>
                        <option value="MONTHLY">Ежемесячно</option>
                      </select>
                    </label>
                    <label className="space-y-1 text-xs text-txt-muted">
                      <span>Способ передачи</span>
                      <select value={fulfillmentMethod} onChange={(event) => setFulfillmentMethod(event.target.value)} className="min-h-9 w-full rounded-md border border-bdr-subtle bg-surface-1 px-2 text-sm text-txt-primary">
                        <option value="PICKUP">Самовывоз / приём на точке</option>
                        <option value="PARTNER_DELIVERY">Доставка партнёром</option>
                        <option value="CLINIC_COURIER">Курьер клиники</option>
                        <option value="COURIER">Курьерская служба</option>
                      </select>
                    </label>
                  </div>
                  <label className="block space-y-1 text-xs text-txt-muted">
                    <span>Дополнительные условия</span>
                    <textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={3000} rows={3} className="w-full rounded-md border border-bdr-subtle bg-surface-1 p-2 text-sm text-txt-primary" placeholder="Сроки, порядок передачи заказа, дополнительные договорённости…" />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={!canCreate || createMutation.isPending} onClick={() => createMutation.mutate()} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-dv-gold px-3 text-xs font-semibold text-black disabled:opacity-40">
                      <Plus size={14} />Создать проект
                    </button>
                    <button type="button" onClick={() => setShowDraftForm(false)} className="min-h-9 rounded-lg border border-bdr-subtle px-3 text-xs text-txt-primary">Закрыть</button>
                  </div>
                </div>
              )}
            </div>
          )}
          {notice && <p role="status" className="text-xs text-txt-muted">{notice}</p>}
        </div>
      )}
      <ConfirmModal
        open={cancelAgreementId !== null}
        title="Отменить проект соглашения?"
        message="Действующая версия соглашения не изменится."
        confirmLabel="Отменить проект"
        variant="danger"
        onClose={() => setCancelAgreementId(null)}
        onConfirm={() => {
          const agreementId = cancelAgreementId
          setCancelAgreementId(null)
          if (agreementId) cancelMutation.mutate(agreementId)
        }}
      />
    </div>
  )
}

export default PartnerAgreementsPanel
