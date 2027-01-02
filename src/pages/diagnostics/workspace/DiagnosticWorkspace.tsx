import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useQuery } from '@tanstack/react-query'
import { Building2, CalendarClock, FileText, FlaskConical, Handshake, MapPin, TrendingUp, Users, Wallet } from 'lucide-react'

import { DV_INSTANT_TRANSITION, DV_PAGE_ENTER_TRANSITION } from '@/lib/motion'
import { Card } from '@/components/ui/ds/Card'
import { HeroStat, PageHeader } from '@/components/ui/ds/StatCard'
import { QueryError } from '@/components/ui/ds/QueryError'
import { Skeleton } from '@/components/ui/ds/Skeleton'
import { Badge } from '@/components/ui/ds/Badge'
import { Tabs } from '@/components/ui/ds/Misc'
import { countAwaitingAction, countByPhase, type PhaseId } from '@/lib/referralStatus'
import { selectWorkspaceContext } from '@/lib/workspaceContext'
import { resolveDiagnosticWorkspaceEntityId } from '@/lib/diagnosticsWorkspaceContext'
import { getWorkspaceNavigationGroups, resolveWorkspaceTab } from '@/lib/workspaceNavigation'
import { isDiagnosticsWorkspaceScope, resolveDiagnosticsWorkspaceKind } from '@/lib/diagnosticsWorkspacePresentation'
import { queryKeys } from '@/queries/keys'
import { useAuth } from '@/store/auth.store'
import { useIam } from '@/iam'
import * as api from '@/utils/api'
import { useEcosystemUrlContext } from '@/hooks/useEcosystemUrlContext'
import EcosystemCaseFlow from '@/components/ecosystem/EcosystemCaseFlow'
import WorkflowCoachCard from '@/components/onboarding/WorkflowCoachCard'

import { diagnosticWorkspaceRoleLabel, WORKSPACES, type OrgKind } from './config'
import { Pipeline } from './Pipeline'
import { ReferralsTab } from './ReferralsTab'
import { OnlineBookingsTab } from './OnlineBookingsTab'
import { ServicesTab } from './ServicesTab'
import { PaymentsTab } from './PaymentsTab'
import { CashierTab } from './CashierTab'
import DiagnosticSettlements from '@/pages/diagnostics/DiagnosticSettlements'
import { DiagnosticCenterPayouts } from './DiagnosticCenterPayouts'
import { PartnerFinanceControls } from './PartnerFinanceControls'
import { PartnerBranchSubscriptionBilling } from '@/components/billing/PartnerBranchSubscriptionBilling'
import { TeamTab } from './TeamTab'
import { PartnerLocationsTab } from './PartnerLocationsTab'
import { PartnerNetworkPanel } from '@/components/partner-network/PartnerNetworkPanel'
import { WorklistTab } from './WorklistTab'
import { ModalitiesTab } from './ModalitiesTab'
import { canManageDiagnosticEquipmentCatalog } from './branchManagementAccess'
import { OrganizationOnboarding } from '@/components/OrganizationOnboarding'
import { WorkspaceRoleStart } from '@/components/workspaces/WorkspaceRoleStart'

/**
 * One workspace for diagnostic centres and laboratories.
 *
 * `CenterDashboard` and `LabDashboard` were the same screen twice — see
 * `config.ts` for what actually differs. Both entry routes still exist and both
 * sidebar items still work; only the implementation is shared.
 */
export function DiagnosticWorkspace({ kind: pinnedKind }: { kind?: OrgKind }) {
  const reduceMotion = useReducedMotion()
  const { user, activeWorkspace, workspaceContexts } = useAuth()
  const iam = useIam()
  const ecosystem = useEcosystemUrlContext()
  const isSuperadmin = String(user?.platformRole || user?.role || '').toLowerCase() === 'superadmin'
  const activeScopeType = String(activeWorkspace?.scopeType || '').toUpperCase()
  const roleKey = String(activeWorkspace?.roleKey || activeWorkspace?.role || (isSuperadmin ? user?.effectiveRole || user?.role : '') || '').toLowerCase()
  const isFinanceRole = /(finance|cashier|accountant)/.test(roleKey)
  const isRadiologyRole = /(radiologist|radiology_technician)/.test(roleKey)
  const isReceptionRole = /(reception|operator)/.test(roleKey)

  const claimedKind: OrgKind | undefined = resolveDiagnosticsWorkspaceKind(activeScopeType)

  const [orgId, setOrgId] = useState<string>('')
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab')
  const [activeTab, setActiveTabState] = useState(requestedTab || 'referrals')
  const setActiveTab = (nextTab: string) => {
    setActiveTabState(nextTab)
    const next = new URLSearchParams(searchParams)
    next.set('tab', nextTab)
    setSearchParams(next)
  }
  const [phaseFilter, setPhaseFilter] = useState<PhaseId | null>(null)

  const contextsQuery = useQuery({
    queryKey: ['iam', 'me', 'contexts'],
    queryFn: () => api.getMyContexts(),
    enabled: !claimedKind,
  })
  const { data: contextsData, isLoading: contextsLoading, isError: contextsError } = contextsQuery

  const diagnosticContexts = useMemo(
    () => (contextsData?.contexts || workspaceContexts || []).filter(
      (c: any) => isDiagnosticsWorkspaceScope(c.scopeType),
    ),
    [contextsData, workspaceContexts],
  )

  const selectedDiagnosticContext = useMemo(() => {
    if (!activeWorkspace || !isDiagnosticsWorkspaceScope(activeScopeType)) return null
    return diagnosticContexts.find((context: any) => context.id === activeWorkspace.id)
      || selectWorkspaceContext(diagnosticContexts, {
        scopeId: activeWorkspace.scopeId,
        organizationId: activeWorkspace.organizationId,
      }, { allowSingleFallback: false })
  }, [diagnosticContexts, activeWorkspace, activeScopeType])
  const inferredKind: OrgKind | undefined = resolveDiagnosticsWorkspaceKind(selectedDiagnosticContext?.scopeType)
  const kind: OrgKind = pinnedKind ?? claimedKind ?? inferredKind ?? 'CENTER'
  const requiresWorkspaceSelection = !pinnedKind && !claimedKind && !selectedDiagnosticContext
    && (diagnosticContexts.length > 0 || Boolean(activeWorkspace))

  const config = WORKSPACES[kind]
  const canReadOperations = isSuperadmin || iam.hasPermission(kind === 'CENTER' ? 'diagnostics.read' : 'lab.read')
  const canReadFinance = isSuperadmin || iam.hasPermission('billing.read')
  const canManageBilling = isSuperadmin || iam.hasPermission('billing.manage')
  const canReadPartnerBilling = isSuperadmin || canReadFinance || iam.hasPermission('billing.manage') || iam.hasPermission('finance.manage')
  const organizationFinanceAccessQuery = useQuery({
    queryKey: ['diagnostics', 'organization-finance-access', kind, orgId],
    queryFn: () => api.getDiagnosticsPartnerFinanceAccess(kind, orgId),
    enabled: Boolean(orgId) && canReadPartnerBilling,
  })
  const canReadOrganizationFinance = isSuperadmin || organizationFinanceAccessQuery.data?.canReadOrganizationFinance === true
  const canManagePartnerBilling = isSuperadmin || iam.hasPermission('billing.manage') || iam.hasPermission('finance.manage')
  const partnerCashRegisterCacheScope = [
    user?.id || 'anonymous',
    activeWorkspace?.id || 'platform',
    activeWorkspace?.organizationId || '',
    String((activeWorkspace as any)?.branchId || ''),
    roleKey,
  ].join(':')
  const canManageCatalog = kind === 'CENTER'
    ? canManageDiagnosticEquipmentCatalog(activeWorkspace?.roleKey, iam.hasPermission('diagnostics.manage'), isSuperadmin)
    : isSuperadmin || iam.hasPermission('lab.manage')
  const canReadTeam = isSuperadmin || iam.hasPermission('staff.read')
  const isOwnOrg = resolveDiagnosticsWorkspaceKind(activeScopeType) === kind
  const ownOrgId = activeWorkspace && isOwnOrg ? activeWorkspace.scopeId : ''
  const partnerBillingOrganizationId = activeWorkspace && isOwnOrg
    ? String(activeWorkspace.organizationId || '')
    : ''

  // Super Admin needs a private platform catalogue, not the public ecosystem
  // catalogue (which intentionally hides non-public partners and subscription
  // restricted workspaces). Preserve the entity ID for work queues and the
  // canonical organization ID for IAM, invitations and branch administration.
  const { data: catalogueData } = useQuery({
    queryKey: ['platform', 'partner-workspaces', kind],
    queryFn: () => api.getSuperadminPartnerWorkspaces(kind === 'CENTER' ? 'DIAGNOSTIC_CENTER' : 'LABORATORY'),
    enabled: !isOwnOrg && isSuperadmin,
  })
  const catalogue = catalogueData || []

  const pickable = isSuperadmin
    ? catalogue.map((org: any) => ({
        id: org.id,
        organizationId: org.organizationId,
        name: org.name,
        city: org.city,
      }))
    : []
  const selectedCatalogWorkspace = pickable.find((org: any) => org.id === orgId)
  const workspaceDisplayName = isOwnOrg ? activeWorkspace?.name : selectedCatalogWorkspace?.name
  const teamOrganizationId = activeWorkspace && isOwnOrg
    ? String(activeWorkspace.organizationId || selectedDiagnosticContext?.organizationId || orgId)
    : String(selectedCatalogWorkspace?.organizationId || orgId)

  const contextualOrgId = ecosystem.organizationId
  const contextualOrgAuthorized =
    isSuperadmin
    || (isOwnOrg && (contextualOrgId === ownOrgId || contextualOrgId === activeWorkspace?.organizationId))

  useEffect(() => {
    if (contextualOrgId) {
      if (contextualOrgAuthorized) {
        const entityId = resolveDiagnosticWorkspaceEntityId({
          isOwnWorkspace: isOwnOrg && (
            contextualOrgId === ownOrgId || contextualOrgId === activeWorkspace?.organizationId
          ),
          legacyScopeId: ownOrgId,
          requestedEntityId: contextualOrgId,
        })
        if (orgId !== entityId) setOrgId(entityId)
      } else if (orgId && !isOwnOrg && !isSuperadmin) {
        setOrgId('')
      }
      return
    }
    if (isOwnOrg && ownOrgId) { setOrgId(ownOrgId); return }
  }, [activeWorkspace?.organizationId, contextualOrgId, contextualOrgAuthorized, isOwnOrg, ownOrgId, orgId, isSuperadmin])

  // Membership in another organization does not activate that context.
  // Diagnostic API access is available only in the active authorized context;
  // an ecosystem URL organizationId is context, not authorization proof.
  const hasDiagnosticAccess = !requiresWorkspaceSelection && (isSuperadmin || (isOwnOrg && orgId === ownOrgId && (canReadOperations || canReadPartnerBilling)))
  const needsOnboarding = !pinnedKind && !claimedKind && !requiresWorkspaceSelection && !isOwnOrg && !isSuperadmin
    && !contextsLoading && !contextsError && diagnosticContexts.length === 0

  const scope = config.referralScope(orgId)
  const { data: referralsData } = useQuery({
    queryKey: queryKeys.diagnostics.referrals({ ...scope, limit: '100' }),
    queryFn: () => api.getDiagnosticReferrals({ ...scope, limit: '100' }),
    enabled: !!orgId && hasDiagnosticAccess && canReadOperations,
  })
  const referrals = useMemo(
    () => referralsData?.items || referralsData?.data || referralsData?.referrals || [],
    [referralsData],
  )

  const counts = useMemo(() => countByPhase(referrals), [referrals])
  const awaiting = useMemo(() => countAwaitingAction(referrals), [referrals])

  const roleGuide = isFinanceRole
    ? { role: roleKey.includes('cashier') ? 'Кассир' : 'Финансовый специалист', heading: 'Принимайте оплату и следите за расчётами', description: 'Ваш рабочий раздел — касса и финансовые операции. Клинические и организационные настройки не нужны для ежедневной работы.', steps: ['Откройте кассу или расчёты', 'Найдите нужное направление и проверьте сумму', 'Зафиксируйте оплату и проверьте статус расчёта'] }
    : isRadiologyRole
      ? { role: roleKey.includes('technician') ? 'Рентген-лаборант' : 'Рентгенолог', heading: 'Выполняйте исследования и проверяйте результаты', description: 'Начинайте с рабочей очереди. В карточке направления проверяйте клинический контекст, выполняйте свой этап и передавайте результат следующему специалисту.', steps: ['Откройте рабочую очередь или направления', 'Проверьте данные и статус исследования', 'Завершите свой этап и передайте результат'] }
      : isReceptionRole
        ? { role: roleKey.includes('reception') ? 'Регистратор' : 'Оператор', heading: 'Принимайте новые направления и организуйте запись', description: 'Сначала обработайте новые входящие направления. Проверяйте, кто направил пациента, какие данные уже заполнены и какой следующий шаг требуется.', steps: ['Откройте входящие направления', 'Проверьте данные и назначьте следующий шаг', 'Передайте направление ответственному специалисту'] }
        : roleKey.includes('quality')
          ? { role: 'Специалист контроля качества', heading: 'Проверяйте полноту и корректность результата', description: 'Работайте с результатами, ожидающими проверки. Не изменяйте исходные данные без зафиксированной причины.', steps: ['Откройте очередь результатов', 'Проверьте обязательные данные и вложения', 'Зафиксируйте проверку или замечание'] }
          : {
            role: diagnosticWorkspaceRoleLabel(kind, roleKey),
            heading: kind === 'LAB' ? 'Управляйте работой медицинской лаборатории' : 'Управляйте операционной работой диагностического центра',
            description: kind === 'LAB'
              ? 'Контролируйте входящие заказы, приёмку биоматериала, ход исследований, контроль качества и выпуск результатов. Финансовые действия доступны в пределах выданных прав.'
              : 'Контролируйте входящие направления, запись, рабочие очереди и загрузку диагностического центра. Финансовые действия доступны в пределах выданных прав.',
            steps: kind === 'LAB'
              ? ['Проверьте входящие заказы и сроки', 'Отследите приёмку образцов и ход исследований', 'Проверьте передачу результатов на контроль и выпуск']
              : ['Проверьте входящие направления и сроки', 'Откройте рабочую очередь и загрузку центра', 'Передайте исследование следующему ответственному'],
          }
  const roleStartTab = isFinanceRole
    ? (canReadOperations && canManageBilling ? 'cashier' : canReadPartnerBilling ? 'finance' : kind === 'CENTER' ? 'worklist' : 'referrals')
    : kind === 'CENTER' && canReadOperations ? 'worklist'
      : canReadOperations ? 'referrals' : canManageBilling ? 'cashier' : 'finance'

  const tabs = [
    ...(kind === 'CENTER' && canReadOperations ? [
      { id: 'worklist', label: 'Рабочая очередь', icon: <FileText size={14} /> },
      { id: 'online-bookings', label: 'Онлайн-запись', icon: <CalendarClock size={14} /> },
    ] : []),
    ...(kind === 'CENTER' && canManageCatalog ? [
      { id: 'modalities', label: 'Оборудование', icon: <FlaskConical size={14} /> },
    ] : []),
    // The patient payment queue contains referral/patient context. A finance-only
    // partner role can read settlements but must not enter the clinical cashier queue.
    ...(canReadOperations && canManageBilling ? [
      { id: 'cashier', label: 'Касса', icon: <Wallet size={14} /> },
    ] : []),
    ...(canReadOperations ? [
      { id: 'referrals', label: config.referralsLabel, icon: <FileText size={14} /> },
    ] : []),
    ...(canReadPartnerBilling ? [
      { id: 'finance', label: 'Финансы', icon: <TrendingUp size={14} /> },
    ] : []),
    ...(canReadFinance ? [
      { id: 'payments', label: 'Кассовый журнал', icon: <Wallet size={14} /> },
    ] : []),
    ...(canManageCatalog ? [
      { id: 'services', label: config.servicesLabel, icon: <FlaskConical size={14} /> },
    ] : []),
    ...(canReadTeam ? [
      { id: 'team', label: 'Сотрудники', icon: <Users size={14} /> },
    ] : []),
    ...(canReadTeam && isOwnOrg ? [
      { id: 'locations', label: 'Филиалы и география', icon: <MapPin size={14} /> },
      { id: 'partners', label: 'Партнёрская сеть', icon: <Handshake size={14} /> },
    ] : []),
  ]

  // The role-aware drawer owns cross-section navigation. Keep only the
  // workspace-local tabs that are not already present there.
  const sidebarScope = activeWorkspace?.scopeType || (kind === 'CENTER' ? 'DIAGNOSTIC_CENTER' : 'LABORATORY')
  const sidebarRole = activeWorkspace?.roleKey || activeWorkspace?.role || roleKey
  const sidebarItemIds = new Set(
    getWorkspaceNavigationGroups(sidebarScope, sidebarRole).flatMap((group) => group.items.map((item) => item.id)),
  )
  const sidebarTabIds: Record<string, string> = {
    worklist: 'queue',
    referrals: 'referrals',
    cashier: 'cashier',
    finance: 'finance',
    team: 'team',
  }
  const navigationTabs = tabs.filter((tab) => {
    const sidebarItemId = sidebarTabIds[tab.id]
    return !sidebarItemId || !sidebarItemIds.has(sidebarItemId)
  })
  const primaryTabIds = new Set(['worklist', 'referrals', 'online-bookings'])
  const primaryTabs = navigationTabs.filter((tab) => primaryTabIds.has(tab.id))
  const secondaryTabs = navigationTabs.filter((tab) => !primaryTabIds.has(tab.id))
  const activeSecondaryTab = secondaryTabs.find((tab) => tab.id === activeTab)

  const availableTabIds = tabs.map((tab) => tab.id)
  const fallbackTab = availableTabIds.includes(roleStartTab)
    ? roleStartTab
    : availableTabIds[0] || ''
  const availableTabSignature = availableTabIds.join('|')

  // The route is the source of truth for sidebar deep-links and browser
  // back/forward. Invalid or unauthorized tab requests fall back to the
  // first role-allowed workspace section instead of showing an empty panel.
  useEffect(() => {
    const allowedTabs = availableTabSignature ? availableTabSignature.split('|') : []
    const nextTab = resolveWorkspaceTab(requestedTab, allowedTabs, fallbackTab)
    setActiveTabState(nextTab)
    if (requestedTab !== nextTab) {
      const next = new URLSearchParams(searchParams)
      if (nextTab) next.set('tab', nextTab)
      else next.delete('tab')
      setSearchParams(next, { replace: true })
    }
  }, [requestedTab, availableTabSignature, fallbackTab, searchParams, setSearchParams])

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduceMotion ? DV_INSTANT_TRANSITION : DV_PAGE_ENTER_TRANSITION}
      data-onboarding="diagnostic-workspace" className="mx-auto w-full max-w-[1680px] space-y-5 overflow-x-hidden p-3 pb-[calc(var(--dv-bottomnav-height,3.5rem)+var(--dv-safe-bottom)+1rem)] sm:p-5 sm:pb-6 xl:p-6"
    >
      <PageHeader
        eyebrow={kind === 'CENTER' ? 'ПАРТНЁРСКИЙ КАБИНЕТ · ДИАГНОСТИКА' : 'ПАРТНЁРСКИЙ КАБИНЕТ · ЛАБОРАТОРИЯ'}
        title={config.title}
        subtitle={config.subtitle}
        icon={<FlaskConical size={22} />}
        actions={
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Badge variant="outline">{kind === 'CENTER' ? 'Центр' : 'Лаборатория'}</Badge>
            {workspaceDisplayName && (
              <Badge variant="default" className="max-w-[240px] whitespace-normal break-words leading-4">
                {workspaceDisplayName}
              </Badge>
            )}
          </div>
        }
      />

      {!isOwnOrg && !isSuperadmin && contextsLoading && (
        <Card
          role="status"
          aria-label="Загрузка доступных диагностических организаций"
          aria-busy="true"
          padding="md"
          className="space-y-3"
        >
          <div className="flex items-center gap-3">
            <Skeleton variant="circular" width={36} height={36} />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton variant="text" width="44%" />
              <Skeleton variant="text" width="72%" />
            </div>
          </div>
          <Skeleton variant="rectangular" className="h-11 w-full rounded-lg" />
          <Skeleton variant="text" width="58%" />
        </Card>
      )}

      {orgId && hasDiagnosticAccess && (canReadOperations || canReadPartnerBilling || canManageBilling) && (
        <WorkspaceRoleStart
          roleLabel={roleGuide.role}
          compact
          heading={roleGuide.heading}
          description={roleGuide.description}
          steps={roleGuide.steps}
        />
      )}

      {(ecosystem.patientId || ecosystem.caseId) && (
        <EcosystemCaseFlow context={ecosystem} compact />
      )}

      {contextsError && !isOwnOrg && !isSuperadmin && (
        <QueryError what="список ваших организаций" onRetry={() => contextsQuery.refetch()} />
      )}

      {needsOnboarding && (
        <OrganizationOnboarding kind={kind} onComplete={() => window.location.reload()} />
      )}

      {requiresWorkspaceSelection && (
        <Card padding="lg">
          <div className="space-y-2">
            <h2 className="text-lg font-semibold text-txt-primary">Выберите рабочее пространство</h2>
            <p className="text-sm text-txt-secondary">
              В верхнем переключателе выберите нужный диагностический центр или лабораторию. Кабинет не будет открывать первую попавшуюся организацию из списка.
            </p>
          </div>
        </Card>
      )}

      {!contextsLoading && !contextsError && !hasDiagnosticAccess && !requiresWorkspaceSelection && (
        <Card padding="lg">
          <div className="space-y-2">
            <h2 className="text-lg font-semibold text-txt-primary">Нет доступа к рабочему пространству</h2>
            <p className="text-sm text-txt-secondary">
              Это рабочее пространство доступно только владельцам и сотрудникам соответствующего диагностического центра или лаборатории.
            </p>
          </div>
        </Card>
      )}

      {!isOwnOrg && pickable.length > 1 && (
        <Card padding="md">
          <div className="flex flex-wrap items-center gap-3">
            <Building2 size={18} className="shrink-0 text-dv-gold" />
            <select
              value={orgId}
              onChange={(e) => setOrgId(e.target.value)}
              className="min-h-11 flex-1 rounded-lg border border-bdr-subtle bg-surface-1 px-3 py-2 text-sm text-txt-primary focus:outline-none focus:ring-1 focus:ring-dv-gold"
            >
              <option value="">{config.pickerLabel}</option>
              {pickable.map((org: { id: string; name: string; city?: string }) => (
                <option key={org.id} value={org.id}>{org.name}{org.city ? ` — ${org.city}` : ''}</option>
              ))}
            </select>
          </div>
        </Card>
      )}

      {orgId && hasDiagnosticAccess && (
        <>
          {canReadOperations && (
            <Card padding="lg" className="overflow-hidden rounded-2xl border border-bdr-subtle bg-surface-raised shadow-elev-1">
              <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                <HeroStat
                  value={awaiting}
                  label="Ждут вашего действия"
                  hint={`${counts.inProgress} в работе · ${counts.done} завершено`}
                  icon={<FileText size={26} />}
                  tone={awaiting > 0 ? 'gold' : 'success'}
                />
                <Pipeline
                  counts={counts}
                  activePhase={phaseFilter}
                  onSelect={(phase) => { setPhaseFilter(phase); setActiveTab('referrals') }}
                  className="lg:max-w-2xl lg:flex-1"
                />
              </div>
            </Card>
          )}



          {(primaryTabs.length > 0 || secondaryTabs.length > 0) && (
            <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              {primaryTabs.length > 0 && (
                <div data-onboarding="diagnostic-navigation" className="-mx-4 min-w-0 rounded-2xl border border-bdr-subtle bg-surface-2/45 p-2 sm:mx-0">
                  <Tabs
                    tabs={primaryTabs}
                    active={primaryTabs.some((tab) => tab.id === activeTab) ? activeTab : ''}
                    onChange={setActiveTab}
                    wrap
                  />
                </div>
              )}
              {secondaryTabs.length > 0 && (
                <label className="flex min-w-0 items-center gap-2 sm:max-w-xs sm:shrink-0">
                  <span className="shrink-0 text-xs text-txt-muted">Дополнительно</span>
                  <select
                    aria-label="Дополнительные разделы"
                    value={activeSecondaryTab?.id || ''}
                    onChange={(event) => setActiveTab(event.target.value)}
                    className="min-h-11 min-w-0 flex-1 rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary shadow-sm transition-colors focus-visible:border-dv-gold/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/40"
                  >
                    <option value="" disabled>Другие разделы</option>
                    {secondaryTabs.map((tab) => <option key={tab.id} value={tab.id}>{tab.label}</option>)}
                  </select>
                </label>
              )}
            </div>
          )}

          {availableTabIds.includes(activeTab) && (
            <AnimatePresence initial={false} mode="wait">
              <motion.div
                key={activeTab}
                initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                transition={reduceMotion ? DV_INSTANT_TRANSITION : { duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                data-onboarding="diagnostic-operations" className="dv-premium-route"
              >
              <>
              {activeTab === 'worklist' && kind === 'CENTER' && <WorklistTab config={config} orgId={orgId} />}
              {activeTab === 'modalities' && kind === 'CENTER' && <ModalitiesTab config={config} orgId={orgId} />}
              {activeTab === 'online-bookings' && kind === 'CENTER' && <OnlineBookingsTab centerId={orgId} />}
              {activeTab === 'cashier' && <CashierTab config={config} orgId={orgId} />}
              {activeTab === 'referrals' && kind === 'CENTER' && (
                <WorkflowCoachCard
                  topic="diagnosticReferral"
                  title="Направление: от отправки до выданного результата"
                  summary="Клиника и диагностический центр должны одинаково понимать этап заказа. Следующее действие зависит от принятия и фактического выполнения исследования."
                  steps={[
                    { title: "Проверьте отправленное направление", detail: "Отправка не означает принятие. Центр сверяет данные пациента, исследование и полноту направления; при необходимости запрашивает уточнение." },
                    { title: "Подтвердите принятие и назначьте исследование", detail: "После принятия согласуйте условия, время, оборудование и ответственного. Не начинайте исследование по неполному или неоднозначному направлению." },
                    { title: "Проведите исследование и подготовьте заключение", detail: "Отметьте фактическое выполнение, загрузите материалы и передайте их уполномоченному радиологу для оформления и подписи заключения." },
                    { title: "Проверьте и передайте результат", detail: "После проверки подписи используйте штатную выдачу и убедитесь, что клиника получила финальную версию заключения." },
                  ]}
                  warning="SENT не равно ACCEPTED, COMPLETED не равно REVIEWED, а REVIEWED не равно DELIVERED. Не закрывайте направление только по факту отправки."
                  className="mb-4"
                />
              )}
              {activeTab === 'referrals' && (
                <ReferralsTab config={config} orgId={orgId} phaseFilter={phaseFilter} onClearPhase={() => setPhaseFilter(null)} />
              )}
              {activeTab === 'finance' && <div className="space-y-4">
                {kind === 'CENTER' && (
                  <PartnerFinanceControls
                    cacheKey={`diagnostic-center:${orgId}`}
                    title="Финансовая модель диагностического центра"
                    canManage={canManageBilling}
                    branchId={canReadOrganizationFinance ? undefined : String((activeWorkspace as any)?.branchId || '') || undefined}
                    loadLedger={(branchId, period) => api.getDiagnosticsCenterFinanceLedger(orgId, { ...period, branchId: branchId || undefined })}
                    loadPeriodCloses={(branchId) => api.getDiagnosticsCenterFinancePeriodCloses(orgId, branchId || undefined)}
                    recordRefund={(payload) => api.recordDiagnosticsCenterFinanceRefund(orgId, payload)}
                    closePeriod={(payload) => api.closeDiagnosticsCenterFinancePeriod(orgId, payload)}
                  />
                )}
                {kind === 'CENTER' && canReadOrganizationFinance && <DiagnosticCenterPayouts centerId={orgId} />}
                {canReadOrganizationFinance ? <DiagnosticSettlements /> : <p className="text-xs text-txt-muted">Общие расчёты и выплаты доступны в организационном финансовом контексте. Филиальные сотрудники работают с кассовым журналом своего филиала.</p>}
                {partnerBillingOrganizationId && canReadOrganizationFinance && <PartnerBranchSubscriptionBilling key={partnerBillingOrganizationId} organizationId={partnerBillingOrganizationId} canReadBilling={canReadPartnerBilling} canManageBilling={canManagePartnerBilling} />}
              </div>}
              {activeTab === 'services' && <ServicesTab config={config} orgId={orgId} />}
              {activeTab === 'locations' && isOwnOrg && <PartnerLocationsTab organizationId={teamOrganizationId} />}
              {activeTab === 'partners' && isOwnOrg && <PartnerNetworkPanel organizationId={teamOrganizationId} mode="PARTNER" />}
              {activeTab === 'payments' && <PaymentsTab config={config} orgId={orgId} cacheScope={partnerCashRegisterCacheScope} />}
              {activeTab === 'team' && (
                <TeamTab
                  config={config}
                  orgId={teamOrganizationId}
                  centerId={kind === 'CENTER' ? (ownOrgId || orgId) : undefined}
                />
              )}
              </>
              </motion.div>
            </AnimatePresence>
          )}
        </>
      )}
    </motion.div>
  )
}

export default DiagnosticWorkspace
