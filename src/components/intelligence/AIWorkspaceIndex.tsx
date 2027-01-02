import React, { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ChevronDown, MessageCircle, Plus, Trash2, Sparkles, Stethoscope, CalendarDays, AlertCircle, ArrowRight, CheckCircle2, Link2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAIStore } from '@/store/ai.store'
import { useAuth } from '@/store/auth.store'
import { aiBriefing } from '@/utils/api'
import { AIInputArea } from './AIInputArea'
import { ChatMessage, type ChatMsg } from './ChatMessage'
import { ContextPanel } from './ContextPanel'
import { getAIWorkspacePrompts } from '@/lib/aiWorkspacePrompts'
import { useEcosystemUrlContext } from '@/hooks/useEcosystemUrlContext'
import { ConfirmModal } from '@/components/ui/ds/Modal'

const BOOKING_PROMPTS = ['Найди стоматолога рядом со мной и покажи варианты записи','Мне нужна запись к стоматологу. Помоги выбрать клинику и время','Какие стоматологические услуги доступны для записи?']

function renderBriefing(text: string): React.ReactNode {
  const normalized = text.replace(/\\n/g, '\n');
  const lines = normalized.split('\n');

  return lines.map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g).map((part, j) =>
      part.startsWith('**') && part.endsWith('**') && part.length > 4
        ? <strong key={j} className="font-semibold text-txt-primary">{part.slice(2, -2)}</strong>
        : <React.Fragment key={j}>{part}</React.Fragment>,
    );

    return <React.Fragment key={i}>{parts}{i < lines.length - 1 ? <br /> : null}</React.Fragment>;
  });
}

export function AIWorkspaceIndex({ onNavigate }: { onNavigate?: (path: string) => void }) {
  const navigate = useNavigate(); const location = useLocation(); const { clinic, activeWorkspace, user, isAuthenticated } = useAuth()
  const urlContext = useEcosystemUrlContext()
  const [showContext, setShowContext] = useState(false); const [deleteDialogOpen, setDeleteDialogOpen] = useState(false); const [briefing, setBriefing] = useState(''); const [firstActionError, setFirstActionError] = useState(''); const [briefingSuggestions, setBriefingSuggestions] = useState<string[]>([]); const [briefingLoading, setBriefingLoading] = useState(false); const [briefingReady, setBriefingReady] = useState(false)
  const messages = useAIStore(s => s.messages); const suggestions = useAIStore(s => s.suggestions); const proactiveAlerts = useAIStore(s => s.proactiveAlerts); const status = useAIStore(s => s.status); const progress = useAIStore(s => s.progress); const sessionId = useAIStore(s => s.sessionId); const executePrompt = useAIStore(s => s.executePrompt); const loadConversation = useAIStore(s => s.loadConversation); const loadProactiveAlerts = useAIStore(s => s.loadProactiveAlerts); const startNewConversation = useAIStore(s => s.startNewConversation); const deleteConversation = useAIStore(s => s.deleteConversation); const acknowledgeAlert = useAIStore(s => s.acknowledgeAlert); const errorMessage = useAIStore(s => s.errorMessage)
  const bookingIntent = new URLSearchParams(location.search).get('intent') === 'booking'
  const hasLinkedContext = Boolean(urlContext.organizationId || urlContext.branchId || urlContext.patientId || urlContext.caseId)
  const contextPrompt = useMemo(() => {
    const parts = [
      urlContext.organizationId ? `organizationId=${urlContext.organizationId}` : '',
      urlContext.branchId ? `branchId=${urlContext.branchId}` : '',
      urlContext.patientId ? `patientId=${urlContext.patientId}` : '',
      urlContext.caseId ? `caseId=${urlContext.caseId}` : '',
    ].filter(Boolean)
    return parts.length ? `Рабочий контекст DentVision: ${parts.join(', ')}. Используй его как контекст навигации и действий, но не раскрывай идентификаторы пользователю без необходимости.` : ''
  }, [urlContext.organizationId, urlContext.branchId, urlContext.patientId, urlContext.caseId])

  useEffect(() => {
    if (!isAuthenticated) {
      setBriefingLoading(false)
      setBriefingReady(true)
      return
    }

    let cancelled = false
    setBriefingReady(false)
    setBriefingLoading(true)
    void loadConversation()
    void loadProactiveAlerts()
    void aiBriefing()
      .then(result => {
        if (cancelled) return
        setBriefing(result.reply || '')
        setBriefingSuggestions(Array.isArray(result.suggestions) ? result.suggestions.filter(Boolean).slice(0, 4) : [])
      })
      .catch(() => {
        if (!cancelled) {
          setBriefing('')
          setBriefingSuggestions([])
        }
      })
      .finally(() => {
        if (cancelled) return
        setBriefingLoading(false)
        setBriefingReady(true)
      })

    return () => { cancelled = true }
  }, [isAuthenticated, loadConversation, loadProactiveAlerts])
  const displayMessages = useMemo<ChatMsg[]>(() => messages.map(m => ({ ...m, timestamp: m.timestamp instanceof Date ? m.timestamp : new Date(m.timestamp), source: m.source as ChatMsg['source'] })), [messages])
  const send=(text:string)=>{ setFirstActionError(''); void executePrompt(contextPrompt ? `${contextPrompt}\n\nЗапрос пользователя: ${text}` : text).catch((error)=>setFirstActionError(error instanceof Error ? error.message : 'Не удалось выполнить запрос')); }; const go=(path:string)=>{onNavigate?.(path);navigate(path)}; const statusLabel=status==='thinking'?'Думаю…':status==='executing'?'Выполняю…':status==='error'?'Ошибка':'Готов'; const prompts=bookingIntent?BOOKING_PROMPTS:getAIWorkspacePrompts({scopeType:activeWorkspace?.scopeType,roleKey:activeWorkspace?.roleKey||activeWorkspace?.role||user?.role,isPatient:String(user?.role||'').toLowerCase()==='patient'}); const visibleAlerts=proactiveAlerts.filter(a=>!a.acknowledged&&!a.resolved).slice(0,3)
  return <div data-testid="ai-workspace" data-briefing-ready={briefingReady ? 'true' : 'false'} className="relative flex h-full min-h-0 overflow-hidden bg-surface-0 [&_button]:min-h-9 [&_button]:min-w-9"><main className="flex min-h-0 min-w-0 flex-1 flex-col">
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-bdr-subtle/60 px-4 md:px-6"><div className="flex min-w-0 items-center gap-3"><div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-dv-gold/10 text-dv-gold"><Sparkles size={17}/></div><div className="min-w-0"><div className="truncate text-sm font-semibold text-txt-primary">DentVision AI</div><div className="flex items-center gap-1.5 text-[11px] text-txt-muted"><span className={cn('h-1.5 w-1.5 rounded-full',status==='error'?'bg-error':'bg-success')}/>{statusLabel}{(activeWorkspace?.name || clinic?.name) ? ` · ${activeWorkspace?.name || clinic?.name}` : ''}</div></div></div><div className="flex items-center gap-1"><button onClick={()=>setShowContext(v=>!v)} className="hidden h-9 items-center gap-2 rounded-lg px-3 text-xs text-txt-muted hover:bg-surface-2 md:flex"><MessageCircle size={15}/> Контекст</button><button onClick={()=>setShowContext(v=>!v)} aria-label="Контекст" className="flex h-11 w-11 items-center justify-center rounded-lg text-txt-muted hover:bg-surface-2 md:hidden"><MessageCircle size={16}/></button><button onClick={() => void startNewConversation(isAuthenticated, { userId: user?.id, workspaceId: activeWorkspace?.id, clinicId: clinic?.id })} aria-label="Новый диалог" title="Новый диалог" disabled={status === 'thinking' || status === 'executing' || status === 'confirmation'} className="flex h-11 w-11 items-center justify-center rounded-lg text-txt-muted hover:bg-surface-2 disabled:opacity-50"><Plus size={17}/></button>{isAuthenticated && sessionId && <button onClick={() => setDeleteDialogOpen(true)} aria-label="Удалить диалог" title="Удалить диалог" disabled={status === 'thinking' || status === 'executing' || status === 'confirmation'} className="flex h-11 w-11 items-center justify-center rounded-lg text-txt-muted hover:bg-error/10 hover:text-error disabled:opacity-50"><Trash2 size={16}/></button>}</div></header>
    <section className="relative min-h-0 flex-1 overflow-y-auto">{displayMessages.length===0?<div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center px-5 py-10 md:px-8"><div className="mb-7"><div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl border border-bdr-subtle bg-surface-2 shadow-sm"><Stethoscope size={20} className="text-dv-gold"/></div><h1 className="text-2xl font-semibold tracking-tight text-txt-primary md:text-3xl">{bookingIntent?'Помогу организовать запись':isAuthenticated?'Ваш рабочий день под контролем':'Чем помочь?'}</h1><p className="mt-2 max-w-xl text-sm leading-6 text-txt-muted">{bookingIntent?'Сначала подберём подходящую клинику или врача. Личные данные запросим только перед подтверждением записи.':'Один рабочий интеллект для клиники, пациентов, диагностики, лабораторий, материалов, обучения и профессиональных задач.'}</p></div>
      {hasLinkedContext&&<div className="mb-5 flex items-start gap-3 rounded-2xl border border-dv-gold/20 bg-dv-gold/5 px-4 py-3"><div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-dv-gold/10 text-dv-gold"><Link2 size={15}/></div><div className="min-w-0"><div className="text-xs font-semibold text-txt-primary">Связанный рабочий контекст</div><p className="mt-1 text-[11px] leading-5 text-txt-muted">AI открыт из другого раздела DentVision и сохраняет выбранный контекст для следующего действия.</p><div className="mt-2 flex flex-wrap gap-1.5">{urlContext.patientId&&<span className="rounded-full border border-bdr-subtle bg-surface-1 px-2 py-1 text-[10px] text-txt-secondary">Пациент выбран</span>}{urlContext.caseId&&<span className="rounded-full border border-bdr-subtle bg-surface-1 px-2 py-1 text-[10px] text-txt-secondary">Кейс выбран</span>}{urlContext.branchId&&<span className="rounded-full border border-bdr-subtle bg-surface-1 px-2 py-1 text-[10px] text-txt-secondary">Филиал выбран</span>}</div></div></div>}
      {isAuthenticated&&!bookingIntent&&(briefing||briefingLoading)&&<div className="mb-4 rounded-2xl border border-bdr-subtle bg-surface-2 p-4 shadow-sm"><div className="flex items-center gap-2 text-xs font-semibold text-txt-primary"><CalendarDays size={15} className="text-dv-gold"/> Сегодня</div>{briefingLoading?<div className="mt-3 h-4 w-2/3 animate-pulse rounded bg-surface-3"/>:<><p className="mt-3 text-sm leading-6 text-txt-muted">{renderBriefing(briefing)}</p>{briefingSuggestions.length>0&&<div className="mt-4 flex flex-wrap gap-2">{briefingSuggestions.map(action=><button key={action} onClick={()=>send(action)} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-bdr-subtle bg-surface-1 px-3 py-1.5 text-xs font-medium text-txt-primary transition hover:border-bdr-focus hover:bg-surface-3">{action}<ArrowRight size={12} className="text-dv-gold"/></button>)}</div>}</>}</div>}
      {isAuthenticated&&!bookingIntent&&visibleAlerts.length>0&&<div className="mb-5 space-y-2"><div className="flex items-center justify-between px-1"><span className="text-xs font-semibold text-txt-primary">Что требует внимания</span><span className="text-[10px] text-txt-muted">AI обнаружил</span></div>{visibleAlerts.map(alert=>{const path=alert.action?.type?.startsWith('/')?alert.action.type:null;return <div key={alert.id} className="flex items-center gap-3 rounded-2xl border border-bdr-subtle bg-surface-2 px-4 py-3 shadow-sm"><div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-dv-gold/10 text-dv-gold"><AlertCircle size={15}/></div><button onClick={()=>path?go(path):send(alert.text)} className="min-h-9 min-w-0 flex-1 text-left"><span className="block text-sm leading-5 text-txt-primary">{alert.text}</span>{path&&<span className="mt-0.5 flex items-center gap-1 text-[11px] text-dv-gold">Открыть <ArrowRight size={11}/></span>}</button><button onClick={()=>acknowledgeAlert(alert.id)} aria-label="Скрыть уведомление" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-txt-muted hover:bg-surface-3"><CheckCircle2 size={15}/></button></div>})}</div>}
      {bookingIntent&&!isAuthenticated&&<div className="mb-5 rounded-2xl border border-bdr-focus bg-dv-gold/5 p-4"><div className="flex items-start gap-3"><div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-dv-gold/10 text-dv-gold"><Stethoscope size={16}/></div><div className="min-w-0 flex-1"><div className="text-sm font-semibold text-txt-primary">Поиск врача начинается без анкеты</div><p className="mt-1 text-xs leading-5 text-txt-muted">Сначала выберем направление и клинику. Вход понадобится только перед подтверждением записи.</p><button onClick={()=>go('/login?role=patient')} className="mt-3 inline-flex items-center gap-2 rounded-xl bg-dv-gold px-4 py-2 text-xs font-semibold text-dv-gold-on">Начать поиск <ArrowRight size={13}/></button></div></div></div>}
      <div className="grid gap-2 sm:grid-cols-2">{prompts.map(prompt=><button key={prompt} onClick={()=>isAuthenticated||!bookingIntent?send(prompt):go('/login?role=patient')} className="group rounded-xl border border-bdr-subtle bg-surface-2 px-4 py-3 text-left text-sm transition hover:border-bdr-focus hover:bg-surface-3"><span className="block pr-5 text-txt-primary">{prompt}</span><span className="mt-1 block text-xs text-txt-muted opacity-0 transition group-hover:opacity-100">{bookingIntent&&!isAuthenticated?'Начать поиск →':'Передать AI →'}</span></button>)}</div>
      {!isAuthenticated&&!bookingIntent&&<div className="mt-5 flex items-start gap-2 rounded-xl border border-bdr-subtle bg-surface-1 px-3 py-2.5 text-xs text-txt-muted"><AlertCircle size={14} className="mt-0.5 shrink-0"/>Для персональных данных и действий в клинике потребуется вход.</div>}</div>:<div className="mx-auto w-full max-w-3xl px-4 py-6 md:px-8 md:py-8"><div className="space-y-5">{displayMessages.map(message=><ChatMessage key={message.id} msg={message} onAction={(query:string)=>{if(query.startsWith('/'))go(query)}}/>)}</div>{(errorMessage||firstActionError)&&<div role="alert" className="mt-4 rounded-lg border border-error/20 bg-error/5 px-3 py-2 text-xs text-error">{errorMessage||firstActionError}</div>}{suggestions.length>0&&status==='idle'&&<div className="mt-5 flex flex-wrap gap-2">{suggestions.slice(0,4).map(s=><button key={s.id} onClick={()=>send(s.label)} className="rounded-full border border-bdr-subtle px-3 py-1.5 text-xs text-txt-muted hover:bg-surface-2">{s.label}</button>)}</div>}</div>}</section>
    <div className="shrink-0 border-t border-bdr-subtle/50 bg-surface-0/95 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 backdrop-blur md:px-6"><div className="mx-auto w-full max-w-3xl"><AIInputArea onSend={send} disabled={status==='thinking'||status==='executing'} status={status==='confirmation'?'executing':status} progress={progress} placeholder={bookingIntent?'Например: хочу записаться на чистку зубов':'Спросите DentVision AI…'}/><div className="mt-2 text-center text-[10px] text-txt-muted">AI помогает с навигацией и действиями. Клинические решения и данные пациента требуют проверки.</div></div></div></main>{showContext&&<aside className="absolute inset-y-0 right-0 z-20 w-[min(380px,92vw)] border-l border-bdr-subtle bg-surface-0 shadow-2xl md:relative md:w-[360px] md:shadow-none"><div className="flex h-14 items-center justify-between border-b border-bdr-subtle/60 px-4"><div className="text-sm font-semibold text-txt-primary">Контекст</div><button onClick={()=>setShowContext(false)} className="rounded-lg p-2 text-txt-muted hover:bg-surface-2"><ChevronDown size={16} className="rotate-90"/></button></div><div className="h-[calc(100%-56px)] overflow-y-auto"><ContextPanel onClose={()=>setShowContext(false)}/></div></aside>}<ConfirmModal
      open={deleteDialogOpen}
      onClose={() => setDeleteDialogOpen(false)}
      onConfirm={() => void deleteConversation({ userId: user?.id, workspaceId: activeWorkspace?.id, clinicId: clinic?.id })}
      title="Удалить диалог?"
      message="Сообщения этой переписки будут удалены из хранилища DentVision AI. После удаления откроется новый пустой диалог. Действие нельзя отменить."
      confirmLabel="Удалить диалог"
      variant="danger"
    /></div>
}
export default AIWorkspaceIndex