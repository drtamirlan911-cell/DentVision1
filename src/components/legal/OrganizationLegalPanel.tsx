import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Download, Eye, FileCheck2, FileText, RefreshCw, ShieldCheck } from 'lucide-react'

import { Button } from '@/components/ui/ds/Button'
import { ConfirmModal } from '@/components/ui/ds/Modal'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/ds/Card'
import { useToast } from '@/components/ui/ds/Toast'
import { useAuth } from '@/store/auth.store'
import * as api from '@/utils/api'

type LegalForm = {
  legalName: string
  bin: string
  director: string
  address: string
  iban: string
  phone: string
  email: string
  legalDetails: Record<string, string>
}

const EMPTY_FORM: LegalForm = {
  legalName: '',
  bin: '',
  director: '',
  address: '',
  iban: '',
  phone: '',
  email: '',
  legalDetails: {},
}

type LegalProfileFieldKey = 'legalName' | 'bin' | 'director' | 'address' | 'iban' | 'phone' | 'email'

const REQUIRED_FIELDS: Array<{ key: LegalProfileFieldKey; label: string; placeholder: string }> = [
  { key: 'legalName', label: 'Юридическое наименование', placeholder: 'Точное наименование по регистрационным данным' },
  { key: 'bin', label: 'БИН / ИИН', placeholder: '12 цифр — проверьте реквизит вручную' },
  { key: 'director', label: 'Руководитель / уполномоченный подписант', placeholder: 'ФИО согласно документам организации' },
  { key: 'address', label: 'Юридический адрес', placeholder: 'Адрес регистрации организации' },
  { key: 'iban', label: 'IBAN', placeholder: 'Счёт организации в формате KZ…' },
]

const PARTNER_DETAIL_FIELDS: Record<string, Array<{ key: string; label: string; placeholder: string }>> = {
  CLINIC: [
    { key: 'ClinicDirectorTitle', label: 'Должность подписанта', placeholder: 'Например, директор — только если это подтверждено документами' },
    { key: 'ClinicLicense', label: 'Лицензия клиники', placeholder: 'Номер и дата лицензии' },
    { key: 'ClinicBank', label: 'Банк клиники', placeholder: 'Полное наименование банка' },
    { key: 'ClinicBIC', label: 'БИК клиники', placeholder: 'БИК банка' },
    { key: 'ClinicKBE', label: 'КБЕ клиники', placeholder: 'Код бенефициара' },
  ],
  DIAGNOSTIC_CENTER: [
    { key: 'DiagnosticCenterDirectorTitle', label: 'Должность подписанта', placeholder: 'Должность по документам' },
    { key: 'DiagnosticCenterDoc', label: 'Основание полномочий', placeholder: 'Устав, доверенность или иной документ' },
    { key: 'DiagnosticCenterLicense', label: 'Лицензия диагностического центра', placeholder: 'Номер и дата лицензии' },
    { key: 'DiagnosticCenterBank', label: 'Банк диагностического центра', placeholder: 'Полное наименование банка' },
    { key: 'DiagnosticCenterBIC', label: 'БИК диагностического центра', placeholder: 'БИК банка' },
  ],
  LABORATORY: [
    { key: 'LabDirectorTitle', label: 'Должность подписанта', placeholder: 'Должность по документам' },
    { key: 'LabDirectorDoc', label: 'Основание полномочий', placeholder: 'Устав или доверенность' },
    { key: 'LabPermits', label: 'Разрешения / лицензии лаборатории', placeholder: 'Номера и даты документов' },
    { key: 'LabBank', label: 'Банк лаборатории', placeholder: 'Полное наименование банка' },
    { key: 'LabBIC', label: 'БИК лаборатории', placeholder: 'БИК банка' },
  ],
  SUPPLIER: [
    { key: 'SupplierDirectorDoc', label: 'Основание полномочий', placeholder: 'Устав или доверенность' },
    { key: 'SupplierDirectorTitle', label: 'Должность подписанта', placeholder: 'Должность по документам' },
    { key: 'SupplierBank', label: 'Банк поставщика', placeholder: 'Полное наименование банка' },
    { key: 'SupplierBIC', label: 'БИК поставщика', placeholder: 'БИК банка' },
    { key: 'SupplierKBE', label: 'КБЕ поставщика', placeholder: 'Код бенефициара' },
  ],
  EDUCATION_CENTER: [
    { key: 'AcademyAuthority', label: 'Основание полномочий академии', placeholder: 'Устав, доверенность или иной документ' },
    { key: 'AcademyBankDetails', label: 'Банковские реквизиты академии', placeholder: 'Банк, БИК, IBAN, КБЕ' },
  ],
  LECTURER: [
    { key: 'LecturerDoc', label: 'Документ, удостоверяющий личность', placeholder: 'Вид и номер документа' },
    { key: 'LecturerStatus', label: 'Статус лектора', placeholder: 'ИП, физическое лицо или иной статус' },
    { key: 'LecturerID', label: 'Идентификатор преподавателя', placeholder: 'Подтверждённый идентификатор' },
    { key: 'LecturerIIN', label: 'ИИН лектора', placeholder: '12 цифр' },
    { key: 'LecturerBank', label: 'Банк лектора', placeholder: 'Полное наименование банка' },
    { key: 'LecturerBIC', label: 'БИК банка', placeholder: 'БИК банка' },
    { key: 'LecturerInvoice', label: 'Реквизиты для счёта', placeholder: 'Реквизиты выставления счёта' },
  ],
};

const COMMON_NDA_FIELDS = [
  { key: 'NDATerm', label: 'Срок конфиденциальности', placeholder: 'Срок должен быть согласован юристом' },
  { key: 'NDApenalty', label: 'Неустойка по NDA', placeholder: 'Сумма и валюта по согласованному условию' },
];

function legalPartnerTypeForForm(organizationType: string, partnerType?: string): string {
  const value = String(partnerType || organizationType || '').toUpperCase();
  if (value === 'ACADEMY') return 'EDUCATION_CENTER';
  if (value === 'SUPPLIER_COMPANY') return 'SUPPLIER';
  if (value === 'DENTAL_LAB') return 'LABORATORY';
  return value;
}

function statusLabel(status: string): string {
  const values: Record<string, string> = {
    DRAFT: 'Черновик',
    REVIEW: 'На проверке',
    PENDING_COUNTERPART: 'Ожидает вторую сторону',
    SIGNATURE_PENDING: 'Ожидает ЭЦП',
    SIGNED: 'Подписан',
    ACCEPTED: 'Принят',
    EXECUTED: 'Исполнен',
    ACTIVE: 'Действует',
    PUBLISHED: 'Опубликован',
    CANCELLED: 'Отменён',
  }
  return values[String(status || '').toUpperCase()] || status || 'Не указан'
}

export default function OrganizationLegalPanel() {
  const toast = useToast()
  const queryClient = useQueryClient()
  const { user, activeWorkspace } = useAuth()
  const [form, setForm] = useState<LegalForm>(EMPTY_FORM)
  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(null)
  const [hydratedLegalProfileKey, setHydratedLegalProfileKey] = useState('')
  const [templateWarning, setTemplateWarning] = useState<string[]>([])
  const [showRegenerateConfirm, setShowRegenerateConfirm] = useState(false)
  // Query caches survive logout and workspace changes. Include the authenticated
  // identity as well as the organization so one owner's legal profile or contract
  // cannot be rendered in another user's session.
  const activeOrganizationContextKey = `${user?.id || 'anonymous'}:${activeWorkspace?.organizationId || activeWorkspace?.id || 'unscoped'}`

  const organization = useQuery({
    queryKey: ['my-organization', activeOrganizationContextKey],
    queryFn: api.getMyOrganization,
    retry: false,
    staleTime: 30_000,
  })
  const legalOwnerRole = organization.data?.canManageLegal === true

  const legalPartner = useQuery({
    queryKey: ['my-organization-legal-profile', activeOrganizationContextKey],
    queryFn: api.getMyOrganizationLegalProfile,
    enabled: Boolean(organization.data?.organization?.id && organization.data?.canManageLegal),
    retry: false,
    staleTime: 15_000,
  })

  const documents = useQuery({
    queryKey: ['my-partner-legal-documents', activeOrganizationContextKey, legalPartner.data?.id || null],
    queryFn: api.getMyPartnerLegalDocuments,
    enabled: Boolean(legalPartner.data?.id),
    retry: false,
  })

  const selectedDocument = useQuery({
    queryKey: ['my-partner-legal-document', activeOrganizationContextKey, selectedDocumentId],
    queryFn: () => api.getMyPartnerLegalDocument(selectedDocumentId!),
    enabled: Boolean(selectedDocumentId),
    retry: false,
  })

  // Reset local legal data on every organization switch. A form populated for
  // a previous clinic/partner must never be reused in another organization's contract.
  useEffect(() => {
    setForm(EMPTY_FORM)
    setSelectedDocumentId(null)
    setHydratedLegalProfileKey('')
  }, [activeOrganizationContextKey])

  useEffect(() => {
    const org = organization.data?.organization
    const partner = legalPartner.data
    if (!org || !legalPartner.isFetched) return

    const profileKey = `${org.id}:${partner?.id || 'no-legal-profile'}`
    if (hydratedLegalProfileKey === profileKey) return

    setForm({
      legalName: partner?.legalName || org.name || '',
      bin: partner?.bin || org.taxId || '',
      director: partner?.director || '',
      address: partner?.address || org.address || '',
      iban: partner?.iban || '',
      phone: partner?.phone || org.phone || '',
      email: partner?.email || org.email || user?.email || '',
      legalDetails: partner?.legalDetails && typeof partner.legalDetails === 'object' && !Array.isArray(partner.legalDetails)
        ? Object.fromEntries(Object.entries(partner.legalDetails).map(([key, value]) => [key, String(value ?? '')]))
        : {},
    })
    setHydratedLegalProfileKey(profileKey)
  }, [
    organization.data?.organization,
    legalPartner.data,
    legalPartner.isFetched,
    hydratedLegalProfileKey,
    user?.email,
  ])

  const refreshLegalQueries = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['my-organization'] }),
      queryClient.invalidateQueries({ queryKey: ['my-organization-legal-profile'] }),
      queryClient.invalidateQueries({ queryKey: ['my-partner-legal-documents'] }),
      queryClient.invalidateQueries({ queryKey: ['my-partner-legal-document'] }),
      queryClient.invalidateQueries({ queryKey: ['my-partner-legal-invoices'] }),
      queryClient.invalidateQueries({ queryKey: ['my-partner-legal-history'] }),
    ])
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        legalName: form.legalName.trim(),
        bin: form.bin.trim(),
        director: form.director.trim(),
        address: form.address.trim(),
        iban: form.iban.trim(),
        phone: form.phone.trim(),
        email: form.email.trim().toLowerCase(),
        legalDetails: form.legalDetails,
      }
      const missing = REQUIRED_FIELDS.filter((field) => !payload[field.key])
      if (missing.length) throw new Error('Заполните обязательные реквизиты: ' + missing.map((field) => field.label).join(', '))
      if (!/^\d{12}$/.test(payload.bin)) throw new Error('БИН/ИИН должен содержать ровно 12 цифр.')
      if (!/^KZ\d{5}[0-9A-HJ-NPR-Z]{13}$/i.test(payload.iban.replace(/\s+/g, ''))) {
        throw new Error('Проверьте структуру IBAN. Контрольные цифры дополнительно проверит сервер.')
      }
      if (legalPartner.data?.id) return api.updateMyPartnerLegalProfile(payload)
      return api.createMyOrganizationLegalPackage(payload)
    },
    onSuccess: async (result: any) => {
      const missing = Array.isArray(result?.missingTypes) ? result.missingTypes : []
      const createdDocuments = Array.isArray(result?.createdDocuments) ? result.createdDocuments : []
      setTemplateWarning(missing)
      if (missing.length) {
        toast.error('Реквизиты сохранены, но часть утверждённых шаблонов отсутствует. Проверьте список документов.')
      } else if (createdDocuments.length) {
        toast.success(`Реквизиты сохранены. Создано новых черновиков: ${createdDocuments.length}; прежние версии сохранены.`)
      } else {
        toast.success(legalPartner.data?.id ? 'Юридические реквизиты сохранены' : 'Юридический пакет сформирован')
      }
      await refreshLegalQueries()
    },
    onError: (error: any) => {
      const missing = Array.isArray(error?.missingTypes) ? error.missingTypes : []
      setTemplateWarning(missing)
      if (error?.code === 'LEGAL_TEMPLATES_MISSING' && missing.length) {
        toast.error(`Не хватает опубликованных шаблонов: ${missing.join(', ')}. Юридический пакет не активирован.`)
      } else {
        toast.error(error?.message || 'Не удалось сохранить юридические реквизиты')
      }
    },
  })

  const regenerateMutation = useMutation({
    mutationFn: api.regenerateMyPartnerLegalDocuments,
    onSuccess: async (result: any) => {
      setSelectedDocumentId(null)
      const missing = Array.isArray(result?.missingTypes) ? result.missingTypes : []
      setTemplateWarning(missing)
      if (missing.length) {
        toast.error('Не созданы новые черновики: отсутствуют опубликованные утверждённые шаблоны.')
      } else {
        toast.success(`Создано новых черновиков: ${Number(result?.createdCount || result?.documents?.length || 0)}. Существующие и подписанные редакции не изменены.`)
      }
      await refreshLegalQueries()
    },
    onError: (error: any) => toast.error(error?.message || 'Не удалось создать новые черновики'),
  })

  const update = (key: keyof LegalForm, value: string) => setForm((current) => ({ ...current, [key]: value }))
  const updateLegalDetail = (key: string, value: string) => setForm((current) => ({
    ...current,
    legalDetails: { ...current.legalDetails, [key]: value },
  }))

  const downloadDocument = async (documentId: string) => {
    try {
      const result = await api.exportMyPartnerLegalDocument(documentId)
      const blob = new Blob([String(result?.content || '')], { type: 'text/html;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `DentVision-${String(result?.documentNumber || documentId)}.html`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    } catch (error: any) {
      toast.error(error?.message || 'Не удалось экспортировать документ')
    }
  }

  if (organization.isLoading) {
    return <Card><CardContent className="py-6 text-sm text-txt-muted">Загружаем юридический профиль организации…</CardContent></Card>
  }

  if (organization.isError || !organization.data?.organization) {
    return (
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><FileCheck2 size={17} /> Юридические документы организации</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <p className="text-sm text-txt-muted">Не удалось определить текущую организацию. Выберите рабочий контекст организации и повторите загрузку.</p>
          <Button variant="secondary" className="min-h-11" loading={organization.isFetching} onClick={() => { void organization.refetch() }}>Повторить</Button>
        </CardContent>
      </Card>
    )
  }

  if (!legalOwnerRole) {
    return (
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><FileCheck2 size={17} /> Юридические документы организации</CardTitle></CardHeader>
        <CardContent>
          <p className="text-sm leading-6 text-txt-muted">Юридический пакет и реквизиты может оформлять только уполномоченный владелец или руководитель организации. Передайте задачу ответственному лицу.</p>
        </CardContent>
      </Card>
    )
  }

  const org = organization.data.organization
  const partner = legalPartner.data
  const docs = documents.data || []
  const legalDetailType = legalPartnerTypeForForm(String(org.type || ''), partner?.type)
  const additionalFields = PARTNER_DETAIL_FIELDS[legalDetailType] || []
  const supportedLegalOrganizationTypes = new Set([
    'CLINIC', 'CORPORATE', 'DIAGNOSTIC_CENTER', 'LABORATORY',
    'SUPPLIER', 'SUPPLIER_COMPANY', 'ACADEMY',
  ])

  if (!supportedLegalOrganizationTypes.has(String(org.type || '').toUpperCase())) {
    return (
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><FileCheck2 size={17} /> Юридические документы организации</CardTitle></CardHeader>
        <CardContent>
          <p className="text-sm leading-6 text-txt-muted">
            Для типа «{org.type}» пока нет утверждённого шаблона договора. DentVision не будет подменять его договором клиники или другого партнёра. Организация останется в статусе проверки до подготовки отдельного юридического пакета.
          </p>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><FileCheck2 size={17} className="text-dv-gold" /> Юридический пакет организации</CardTitle>
          <p className="text-xs leading-5 text-txt-muted">{org.name} · {org.type}</p>
          <p className="text-xs leading-5 text-txt-muted">Этот раздел предназначен для юридических реквизитов и договоров. Он не нужен для создания аккаунта и первичной настройки кабинета: сначала можно подготовить рабочий профиль, а реквизиты внести перед оформлением договоров и юридической проверкой.</p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 text-xs leading-5 text-txt-secondary" role="note">
            Заполняйте реквизиты строго по регистрационным и банковским документам. DentVision не подставляет вымышленные БИН/ИИН, ФИО подписанта или IBAN.
          </div>
          {legalPartner.isError && (
            <div className="flex items-start gap-2 rounded-xl border border-error/20 bg-error/5 p-3 text-xs text-txt-secondary" role="alert">
              <AlertTriangle size={15} className="mt-0.5 shrink-0 text-error" />
              Не удалось загрузить существующий юридический профиль. Проверьте права юридического владельца и повторите запрос.
              <Button size="sm" variant="ghost" className="min-h-9" onClick={() => { void legalPartner.refetch() }}>Повторить</Button>
            </div>
          )}
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); saveMutation.mutate() }}>
            {REQUIRED_FIELDS.map((field) => (
              <label key={field.key} className="grid gap-1.5 text-xs text-txt-secondary">
                <span>{field.label} <span className="text-error">*</span></span>
                <input
                  value={form[field.key]}
                  onChange={(event) => update(field.key, event.target.value)}
                  placeholder={field.placeholder}
                  maxLength={field.key === 'bin' ? 12 : 180}
                  inputMode={field.key === 'bin' ? 'numeric' : 'text'}
                  autoComplete="off"
                  className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-0 px-3 text-sm text-txt-primary outline-none transition-colors focus:border-dv-gold/60"
                  required
                />
              </label>
            ))}
            <label className="grid gap-1.5 text-xs text-txt-secondary">
              <span>Телефон</span>
              <input value={form.phone} onChange={(event) => update('phone', event.target.value)} maxLength={40} className="min-h-11 rounded-xl border border-bdr-subtle bg-surface-0 px-3 text-sm text-txt-primary outline-none focus:border-dv-gold/60" />
            </label>
            <label className="grid gap-1.5 text-xs text-txt-secondary">
              <span>Email</span>
              <input type="email" value={form.email} onChange={(event) => update('email', event.target.value)} maxLength={160} className="min-h-11 rounded-xl border border-bdr-subtle bg-surface-0 px-3 text-sm text-txt-primary outline-none focus:border-dv-gold/60" />
            </label>
            {(additionalFields.length > 0 || COMMON_NDA_FIELDS.length > 0) && (
              <section className="space-y-3 rounded-xl border border-bdr-subtle bg-surface-1 p-3 sm:col-span-2">
                <div>
                  <h3 className="text-sm font-semibold text-txt-primary">Дополнительные договорные реквизиты</h3>
                  <p className="mt-1 text-xs leading-5 text-txt-muted">Эти данные попадут только в черновики договоров вашей организации. Не заполняйте значения по предположению.</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {[...additionalFields, ...COMMON_NDA_FIELDS].map((field) => (
                    <label key={field.key} className="grid gap-1.5 text-xs text-txt-secondary">
                      <span>{field.label}</span>
                      <input
                        value={form.legalDetails[field.key] || ''}
                        onChange={(event) => updateLegalDetail(field.key, event.target.value)}
                        placeholder={field.placeholder}
                        maxLength={1000}
                        autoComplete="off"
                        className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-0 px-3 text-sm text-txt-primary outline-none focus:border-dv-gold/60"
                      />
                    </label>
                  ))}
                </div>
              </section>
            )}
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
              <Button type="submit" className="min-h-11" loading={saveMutation.isPending}>
                {partner ? 'Сохранить реквизиты' : 'Сформировать юридический пакет'}
              </Button>
              {partner && (
                <Button
                  type="button"
                  variant="secondary"
                  className="min-h-11"
                  loading={regenerateMutation.isPending}
                  onClick={() => setShowRegenerateConfirm(true)}
                >
                  <RefreshCw size={14} /> Создать новые черновики
                </Button>
              )}
            </div>
          </form>
          {templateWarning.length > 0 && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 text-sm" role="alert">
              <p className="font-semibold text-txt-primary">Не хватает утверждённых шаблонов</p>
              <p className="mt-1 text-xs leading-5 text-txt-muted">Реквизиты сохранены, но новые договоры не создавались. Заполните и опубликуйте в правовом модуле шаблоны:</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-txt-secondary">
                {templateWarning.map((type) => <li key={type}>{type}</li>)}
              </ul>
            </div>
          )}
          {partner && (
            <div className="grid gap-2 rounded-xl border border-bdr-subtle bg-surface-1 p-3 text-xs sm:grid-cols-2">
              <p><span className="text-txt-muted">Профиль:</span> {partner.type}</p>
              <p><span className="text-txt-muted">План:</span> {partner.plan || '—'}</p>
              <p><span className="text-txt-muted">Пакет:</span> {partner.id}</p>
              <p><span className="text-txt-muted">Документов:</span> {docs.length}</p>
            </div>
          )}
        </CardContent>
      </Card>

      {partner && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><FileText size={17} className="text-dv-gold" /> Документы и версии</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {documents.isLoading && <p className="text-sm text-txt-muted">Загружаем документы…</p>}
            {documents.isError && <p className="text-sm text-error">Не удалось загрузить документы. Проверьте права юридического владельца.</p>}
            {!documents.isLoading && !documents.isError && docs.length === 0 && (
              <p className="text-sm text-txt-muted">Документы не сформированы. Сохраните проверенные реквизиты выше.</p>
            )}
            {docs.map((doc: any) => (
              <div key={doc.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-bdr-subtle bg-surface-1 p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-txt-primary">{doc.documentNumber || 'Документ'} · v{doc.version}</p>
                  <p className="mt-1 text-xs text-txt-muted">{statusLabel(doc.status)} · {doc.template?.name || doc.templateId}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" className="min-h-10" onClick={() => setSelectedDocumentId(doc.id)}>
                    <Eye size={14} /> Просмотр
                  </Button>
                  <Button size="sm" variant="ghost" className="min-h-10" onClick={() => { void downloadDocument(doc.id) }}>
                    <Download size={14} /> HTML
                  </Button>
                </div>
              </div>
            ))}
            {selectedDocumentId && selectedDocument.isError && (
              <p className="text-xs text-error" role="alert">Не удалось открыть документ. Обновите список и повторите.</p>
            )}
            {selectedDocument.data?.content && selectedDocument.data.id === selectedDocumentId && (
              <div className="space-y-2 rounded-xl border border-bdr-subtle p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-txt-primary">Просмотр: {selectedDocument.data.documentNumber}</p>
                  <Button size="sm" variant="ghost" className="min-h-9" onClick={() => setSelectedDocumentId(null)}>Закрыть</Button>
                </div>
                <iframe
                  title={`Юридический документ ${selectedDocument.data.documentNumber}`}
                  srcDoc={selectedDocument.data.content}
                  sandbox=""
                  referrerPolicy="no-referrer"
                  className="h-[65vh] min-h-[420px] w-full rounded-lg border border-bdr-subtle bg-white"
                />
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {partner && (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck size={17} className="text-dv-gold" /> Статус юридической подписи</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 text-sm leading-6 text-txt-secondary">
              <strong className="text-txt-primary">ЭЦП НУЦ РК / eGov пока не подключена.</strong> Подтверждение ознакомления внутри DentVision не является ЭЦП и не переводит документ в статус подписанного. Верификация организации останется закрытой, пока сервер не проверит сертификат, подпись и точный подписанный текст.
            </div>
            <p className="text-xs text-txt-muted">Сейчас можно сверить реквизиты, просмотреть и подготовить черновики. До завершения юридической верификации и подтверждения мест хранения данных не загружайте в DentVision данные пациентов и клинические документы и не открывайте партнёрам доступ к ним.</p>
          </CardContent>
        </Card>
      )}
      <ConfirmModal
        open={showRegenerateConfirm}
        onClose={() => setShowRegenerateConfirm(false)}
        onConfirm={() => regenerateMutation.mutate()}
        title="Создать новые черновики?"
        message="Для всех обязательных договоров будут созданы новые черновики. Уже опубликованные и подписанные версии, их содержание и история останутся неизменными."
        confirmLabel="Создать черновики"
        variant="warning"
      />
    </div>
  )
}
