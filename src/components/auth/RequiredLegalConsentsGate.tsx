import React from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileCheck, Loader2, RefreshCw, ShieldAlert } from 'lucide-react'

import { Button } from '@/components/ui/ds/Button'
import { Card } from '@/components/ui/ds/Card'
import { useToast } from '@/components/ui/ds/Toast'
import OrganizationLegalPanel from '@/components/legal/OrganizationLegalPanel'
import * as api from '@/utils/api'
import type { RequiredConsentItem } from '@/utils/api'
import { useAuth } from '@/store/auth.store'

/**
 * One role-derived legal gate for every authenticated workspace.
 * The API independently enforces the same requirement; this component is not
 * an authorization boundary by itself. Draft or hash-unverified documents are
 * displayed but can never be accepted from this screen.
 */
export function RequiredLegalConsentsGate({ children }: { children: React.ReactNode }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const { user, isAuthenticated, activeWorkspace, effectiveRole } = useAuth()
  // Consent applicability is user- and workspace-context-specific. Reusing a
  // single cache key across account/organization switches can display another
  // person's previous legal decision.
  const queryKey = [
    'required-consents',
    user?.id || 'anonymous',
    activeWorkspace?.id || activeWorkspace?.scopeId || 'personal',
    activeWorkspace?.roleKey || effectiveRole || user?.role || 'unknown',
  ] as const
  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey,
    queryFn: () => api.getRequiredConsents(),
    enabled: Boolean(isAuthenticated && user?.id),
    retry: false,
    staleTime: 15_000,
  })

  const accept = useMutation({
    mutationFn: ({ type, version }: { type: string; version: string }) => api.updateConsent(type, true, version),
    onSuccess: () => {
      toast.success('Согласие сохранено')
      void queryClient.invalidateQueries({ queryKey })
    },
    onError: (error: any) => {
      if (error?.code === 'STALE_CONSENT_VERSION') void queryClient.invalidateQueries({ queryKey: ['required-consents'] })
      toast.error(error?.message || 'Не удалось сохранить согласие')
    },
  })

  if (!isAuthenticated || !user?.id) return <>{children}</>

  if (isLoading) {
    return (
      <div className="flex min-h-[45vh] items-center justify-center" aria-live="polite" aria-busy="true">
        <Loader2 size={28} className="animate-spin text-dv-gold" />
        <span className="sr-only">Проверяем обязательные документы…</span>
      </div>
    )
  }

  if (isError || !data || !Array.isArray(data.items) || typeof data.allSatisfied !== 'boolean') {
    return (
      <div className="mx-auto flex min-h-[55vh] w-full max-w-2xl items-center justify-center p-4 sm:p-6">
        <Card padding="lg" className="w-full shadow-elev-2" role="alert">
          <div className="flex items-start gap-3">
            <ShieldAlert size={22} className="mt-0.5 shrink-0 text-amber-500" />
            <div>
              <h2 className="text-lg font-semibold text-txt-primary">Не удалось проверить юридические документы</h2>
              <p className="mt-2 text-sm leading-6 text-txt-muted">
                Рабочие данные временно закрыты. Ошибка проверки не считается согласием. Повторите запрос.
              </p>
            </div>
          </div>
          <Button className="mt-5 min-h-11" loading={isFetching} onClick={() => { void refetch() }}>
            <RefreshCw size={15} /> Повторить проверку
          </Button>
        </Card>
      </div>
    )
  }

  if (data.allSatisfied === true) return <>{children}</>

  const pending = data.items.filter((item: RequiredConsentItem) => item.mandatory && item.status !== 'accepted')
  if (pending.length === 0) {
    return (
      <div className="mx-auto flex min-h-[55vh] w-full max-w-2xl items-center justify-center p-4 sm:p-6">
        <Card padding="lg" className="w-full shadow-elev-2" role="alert">
          <h2 className="text-lg font-semibold text-txt-primary">Статус документов не подтверждён</h2>
          <p className="mt-2 text-sm leading-6 text-txt-muted">
            Сервер вернул неполный набор обязательных документов. Защищённые функции останутся закрыты до корректной проверки.
          </p>
          <Button className="mt-5 min-h-11" loading={isFetching} onClick={() => { void refetch() }}>
            <RefreshCw size={15} /> Повторить проверку
          </Button>
        </Card>
      </div>
    )
  }

  const cannotAccept = (item: RequiredConsentItem) => item.status === 'unpublished' || item.documentStatus === 'DRAFT' || !item.requiredVersion

  return (
    <main className="mx-auto flex min-h-[calc(100dvh-7rem)] w-full max-w-3xl items-center justify-center p-4 sm:p-6">
      <Card padding="lg" className="w-full shadow-elev-2">
        <div className="space-y-5">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-dv-gold/10 text-dv-gold">
              <FileCheck size={21} />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-txt-primary">Юридические документы рабочего пространства</h1>
              <p className="mt-1 text-sm leading-6 text-txt-muted">
                Для доступа нужны документы, применимые к вашей роли и организации. Каждый документ принимается отдельно; маркетинговые и ИИ-согласия не включаются в это подтверждение.
              </p>
            </div>
          </div>

          <ul className="divide-y divide-bdr-subtle" aria-label="Обязательные документы">
            {pending.map((item: RequiredConsentItem) => (
              <li key={item.type} className="flex flex-wrap items-center gap-3 py-4">
                <div className="min-w-0 flex-1">
                  {item.link ? (
                    <a href={item.link} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center text-sm font-semibold text-dv-gold underline-offset-2 hover:underline">
                      {item.title}
                    </a>
                  ) : (
                    <p className="text-sm font-semibold text-txt-primary">{item.title}</p>
                  )}
                  <p className="mt-1 text-xs text-txt-muted">
                    Версия {item.requiredVersion}
                    {item.status === 'stale' ? ' · редакция изменилась, требуется повторное принятие' : ''}
                  </p>
                  {cannotAccept(item) && (
                    <p className="mt-2 rounded-lg border border-amber-500/25 bg-amber-500/5 p-3 text-xs leading-5 text-txt-secondary" role="note">
                      Документ пока не опубликован как утверждённая редакция либо не прошёл проверку контрольной суммы. Принять черновик нельзя; доступ откроется после юридического утверждения и публикации.
                    </p>
                  )}
                </div>
                {!cannotAccept(item) && (
                  <Button
                    size="sm"
                    variant="primary"
                    className="min-h-11 shrink-0"
                    loading={accept.isPending && accept.variables?.type === item.type}
                    disabled={accept.isPending}
                    onClick={() => accept.mutate({ type: item.type, version: item.requiredVersion })}
                  >
                    {item.status === 'stale' ? 'Принимаю новую версию' : 'Прочитал и принимаю'}
                  </Button>
                )}
              </li>
            ))}
          </ul>

          <p className="text-xs leading-5 text-txt-muted">
            Согласие на медицинскую обработку, передачу медицинских сведений конкретному получателю, публикацию изображений и использование ИИ оформляется отдельно по цели и не подменяется общими условиями платформы.
          </p>
          {data.organizationId && <OrganizationLegalPanel />}
          <div className="flex justify-end">
            <Button variant="ghost" className="min-h-11" loading={isFetching} onClick={() => { void refetch() }}>
              Обновить статус
            </Button>
          </div>
        </div>
      </Card>
    </main>
  )
}

export default RequiredLegalConsentsGate
