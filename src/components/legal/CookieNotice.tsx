import { useEffect, useState } from 'react'

const ACK_KEY = 'dv_cookie_notice_ack_v1'

/** Informational notice only; this component is not a consent manager. */
export default function CookieNotice() {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    try {
      setVisible(sessionStorage.getItem(ACK_KEY) !== '1')
    } catch {
      setVisible(true)
    }
  }, [])

  const dismiss = () => {
    try {
      sessionStorage.setItem(ACK_KEY, '1')
    } catch {
      // The notice can still be dismissed in this render if storage is disabled.
    }
    setVisible(false)
  }

  if (!visible) return null

  return (
    <aside role="note" aria-label="Уведомление о cookie и внешних сервисах" aria-live="polite" data-testid="cookie-notice"
      className="fixed inset-x-3 top-3 bottom-auto z-floating mx-auto max-h-[min(35vh,16rem)] max-w-5xl overflow-y-auto rounded-2xl border border-bdr-subtle bg-surface-1 p-4 shadow-elev-3 sm:inset-x-5 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-txt-primary">Cookie и технологии хранения</p>
          <p className="mt-1 text-xs leading-5 text-txt-secondary">
            DentVision использует необходимые cookie и хранилища браузера для входа, защиты запросов и настроек. Google Fonts, Google Identity Services (при включённом входе) и Sentry (при заданной конфигурации) могут обращаться к внешним сервисам. Это информационное уведомление, а не панель управления согласием.{' '}
            <a href="/cookies" className="mx-[-0.5rem] mt-1 inline-flex min-h-9 items-center rounded-lg px-2 font-semibold text-dv-gold underline underline-offset-2 transition-colors hover:bg-dv-gold/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold">Подробнее</a>
          </p>
        </div>
        <button type="button" onClick={dismiss} className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-bdr-subtle px-4 text-sm font-semibold text-txt-primary hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold">
          Понятно
        </button>
      </div>
    </aside>
  )
}
