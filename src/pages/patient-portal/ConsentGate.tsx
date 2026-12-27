import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { FileCheck, Loader2 } from 'lucide-react'

import { Card } from '@/components/ui/ds/Card'
import { Button } from '@/components/ui/ds/Button'
import { useToast } from '@/components/ui/ds/Toast'
import * as api from '@/utils/api'

/**
 * The agreements a patient has to accept before the portal will answer.
 *
 * `requireConsent()` guards every patient-portal route, so a patient who has
 * accepted nothing gets 403 `CONSENT_REQUIRED` from all six tabs. Nothing in
 * the app presented those agreements — there was no consent UI anywhere — so
 * the portal was unusable for every patient who had not been walked through it
 * by a clinic. This is the missing screen.
 *
 * Renders `children` once nothing is pending, so the portal below never has to
 * know about the gate.
 */
export function ConsentGate({ children }: { children: React.ReactNode }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [accepting, setAccepting] = useState<string | null>(null)

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ['required-consents'],
    queryFn: () => api.getPatientRequiredConsents(),
    retry: false,
  })

  const accept = useMutation({
    mutationFn: ({ type, version }: { type: string; version: string }) => api.updateConsent(type, true, version),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['required-consents'] }),
    onError: (e: any) => {
      if (e?.code === 'STALE_CONSENT_VERSION') void queryClient.invalidateQueries({ queryKey: ['required-consents'] })
      toast.error(e?.message || 'Не удалось сохранить согласие')
    },
    onSettled: () => setAccepting(null),
  })

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 size={28} className="animate-spin text-dv-gold" />
      </div>
    )
  }

  // A consent-status outage is not proof of consent. Keep clinical data behind
  // the gate until the server positively confirms all mandatory agreements.
  if (isError || !data) {
    return (
      <div className="mx-auto flex min-h-[calc(100dvh-7rem)] w-full max-w-xl items-center justify-center p-4 sm:p-6">
        <Card padding="lg" className="w-full shadow-elev-2" role="alert">
          <h2 className="text-lg font-semibold text-txt-primary">Не удалось проверить согласия</h2>
          <p className="mt-2 text-sm text-txt-muted">Доступ к медицинским данным временно приостановлен. Повторите проверку; кабинет не открывается до подтверждения статуса согласий.</p>
          <Button className="mt-4 min-h-11" loading={isFetching} onClick={() => { void refetch() }}>Повторить проверку</Button>
        </Card>
      </div>
    )
  }
  if (data.allSatisfied === true) return <>{children}</>
  const pending = (data.items || []).filter((i) => i.mandatory && i.status !== 'accepted')
  if (pending.length === 0) {
    return (
      <div className="mx-auto flex min-h-[calc(100dvh-7rem)] w-full max-w-xl items-center justify-center p-4 sm:p-6">
        <Card padding="lg" className="w-full shadow-elev-2" role="alert">
          <h2 className="text-lg font-semibold text-txt-primary">Статус согласий не подтверждён</h2>
          <p className="mt-2 text-sm text-txt-muted">Сервер вернул неполный статус. Кабинет останется закрытым до корректной проверки.</p>
          <Button className="mt-4 min-h-11" loading={isFetching} onClick={() => { void refetch() }}>Повторить проверку</Button>
        </Card>
      </div>
    )
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="mx-auto flex min-h-[calc(100dvh-7rem)] w-full max-w-xl items-center justify-center p-4 sm:p-6"
    >
      <Card padding="lg" className="w-full shadow-elev-2">
        <div className="space-y-5">
          <div className="flex">
            <span
              title="Пациент"
              aria-label="Текущая роль: Пациент"
              data-testid="workspace-role-indicator"
              className="inline-flex min-h-9 items-center rounded-full border border-bdr-subtle bg-surface-1 px-3 py-1 text-xs font-medium text-txt-muted"
            >
              Пациент
            </span>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-dv-gold/10">
              <FileCheck size={22} className="text-dv-gold" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-txt-primary">Прежде чем продолжить</h2>
              <p className="text-sm text-txt-muted">
                Личный кабинет показывает медицинские данные — для доступа нужно принять соглашения.
              </p>
            </div>
          </div>

          <ul className="divide-y divide-bdr-subtle">
            {pending.map((item) => (
              <li key={item.type} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  {item.link ? (
                    <a href={item.link} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-sm font-medium text-dv-gold hover:underline">
                      {item.title}
                    </a>
                  ) : (
                    <p className="text-sm font-medium text-txt-primary">{item.title}</p>
                  )}
                  <p className="text-sm text-txt-muted">
                    Версия {item.requiredVersion}
                    {/* A version bump means re-acceptance, not a first-time one. */}
                    {item.status === 'stale' ? ' · обновилась, нужно принять заново' : ''}
                  </p>
                </div>
                {item.link && Boolean(item.requiredVersion) && item.type !== 'data_processing' && item.documentStatus !== 'DRAFT' ? (
                  <Button size="sm" variant="primary" className="min-h-11" loading={accepting === item.type} onClick={() => { setAccepting(item.type); accept.mutate({ type: item.type, version: item.requiredVersion }) }}>
                    Принимаю
                  </Button>
                ) : (
                  <p className="w-full rounded-lg border border-amber-500/25 bg-amber-500/5 p-3 text-xs text-txt-muted" role="note">
                    Документ не опубликован для принятия. До его юридического утверждения согласие на соответствующую обработку получить нельзя.
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      </Card>
    </motion.div>
  )
}
