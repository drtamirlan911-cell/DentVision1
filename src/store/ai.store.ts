import { create } from 'zustand'
import * as api from '@/utils/api'
import { normalizeAlertTone } from '@/utils/alertTone'

export type AIStorageContext = { userId?: string | null; workspaceId?: string | null; clinicId?: string | null };

export type AIStatus = 'idle' | 'thinking' | 'executing' | 'result' | 'confirmation' | 'error'
export type ContextFocus = 'workspace' | 'patient' | 'appointment' | 'product' | 'course' | 'analytics' | 'invoice' | 'lab'

export interface Intent { id: string; type: string; skill: string; entities: Record<string, unknown>; confidence: number }
export interface Action { id: string; type: string; label: string; confidence: number; params?: Record<string, unknown>; requiresConfirmation?: boolean }
export interface Message { id: string; role: 'user' | 'assistant' | 'system'; content: string; timestamp: Date; skill?: string; source?: string; actions?: Action[]; data?: Record<string, unknown>; recommendations?: Array<Record<string, unknown>>; messageId?: string; feedback?: 'up' | 'down'; learnedHint?: string }
export interface SuggestionChip { id: string; label: string; action?: string }
export interface ProactiveAlert { id: string; type: string; category: string; text: string; priority: number; action?: { type: string }; acknowledged?: boolean; resolved?: boolean }

interface AIState {
  status: AIStatus; currentIntent: string | null; currentAction: string | null; query: string
  conversationContext: { role: 'user' | 'assistant' | 'system'; content: string; intent?: string; action?: { type: string; payload: any } }[]
  messages: Message[]; suggestions: SuggestionChip[]; proactiveAlerts: ProactiveAlert[]; progress: number; sessionId: string | null; errorMessage: string | null
  executePrompt: (text: string) => Promise<void>; sendConfirmation: (confirmed: boolean, data?: any) => Promise<void>
  loadConversation: () => Promise<void>; loadProactiveAlerts: () => Promise<void>
  getConversationLoadGeneration: () => number; setMessagesIfGenerationCurrent: (msgs: Message[], generation: number) => boolean
  startNewConversation: (isAuthenticated: boolean, storageContext?: AIStorageContext) => Promise<void>
  deleteConversation: (storageContext?: AIStorageContext) => Promise<void>
  clearConversation: () => void; setSuggestions: (suggestions: SuggestionChip[]) => void; setSuggestionsFromStrings: (labels: string[]) => void
  addMessage: (msg: Message) => void; setMessages: (msgs: Message[]) => void; addProactiveAlert: (alert: ProactiveAlert) => void; setProactiveAlerts: (alerts: ProactiveAlert[]) => void
  acknowledgeAlert: (id: string) => void; resolveAlert: (id: string) => void; setProgress: (progress: number) => void; setErrorMessage: (msg: string | null) => void
  setAIStatus: (status: AIStatus) => void; setCurrentIntent: (intent: string | null) => void; setCurrentAction: (action: string | null) => void; setQuery: (query: string) => void; resetAI: () => void
}

let conversationLoadGeneration = 0;

export const useAIStore = create<AIState>((set, get) => ({
  status: 'idle', currentIntent: null, currentAction: null, query: '', conversationContext: [], messages: [], suggestions: [], proactiveAlerts: [], progress: 0, sessionId: null, errorMessage: null,
  setAIStatus: status => set({ status }), setCurrentIntent: currentIntent => set({ currentIntent }), setCurrentAction: currentAction => set({ currentAction }), setQuery: query => set({ query }),
  addMessage: msg => set(state => ({ messages: [...state.messages, msg] })), setMessages: messages => set({ messages }),
  getConversationLoadGeneration: () => conversationLoadGeneration,
  setMessagesIfGenerationCurrent: (messages, generation) => {
    if (generation !== conversationLoadGeneration) return false;
    set({ messages });
    return true;
  },
  setSuggestions: suggestions => set({ suggestions }), setSuggestionsFromStrings: labels => set({ suggestions: labels.map((label, i) => ({ id: `s-${i}`, label })) }),
  addProactiveAlert: alert => set(state => ({ proactiveAlerts: [...state.proactiveAlerts, alert].sort((a,b) => b.priority-a.priority).slice(0,8) })),
  setProactiveAlerts: alerts => set({ proactiveAlerts: alerts }),
  acknowledgeAlert: id => set(state => ({ proactiveAlerts: state.proactiveAlerts.map(a => a.id === id ? { ...a, acknowledged: true } : a) })),
  resolveAlert: id => set(state => ({ proactiveAlerts: state.proactiveAlerts.map(a => a.id === id ? { ...a, resolved: true } : a) })),
  setProgress: progress => set({ progress }), setErrorMessage: errorMessage => set({ errorMessage }),

  loadConversation: async () => {
    const generation = ++conversationLoadGeneration;
    try {
      const res = await api.getActiveAiThread();
      if (generation !== conversationLoadGeneration) return;
      const raw = Array.isArray(res?.messages) ? res.messages : Array.isArray(res?.data?.messages) ? res.data.messages : []
      const sessionId = res?.sessionId || res?.data?.sessionId || res?.threadId || res?.data?.threadId || null
      if (!raw.length) { if (sessionId) set({ sessionId }); return }
      const messages: Message[] = raw.filter((m: any) => m && (m.role === 'user' || m.role === 'assistant' || m.role === 'system') && typeof m.content === 'string').map((m: any) => ({ id: String(m.id || crypto.randomUUID()), role: m.role, content: m.content, timestamp: m.timestamp ? new Date(m.timestamp) : new Date() }))
      const history = messages.map(m => ({ role: m.role, content: m.content }))
      set({ messages, sessionId, conversationContext: history })
    } catch { /* persistence is best-effort; chat remains usable */ }
  },

  executePrompt: async text => {
    const { sessionId, conversationContext } = get(); set({ status: 'thinking', errorMessage: null, query: text })
    const history = conversationContext.map(m => ({ role: m.role, content: m.content }))
    const userMsg: Message = { id: crypto.randomUUID(), role: 'user', content: text, timestamp: new Date() }
    try {
      const res = await api.aiChat(text, history, { sessionId } as any)
      const assistantMsg: Message = { id: crypto.randomUUID(), role: 'assistant', content: res.reply, timestamp: new Date(), skill: res.skill, actions: res.actions?.map((a:any) => ({ id:a.id||crypto.randomUUID(), type:a.type, label:a.label||a.type, confidence:a.confidence??1, params:a.params, requiresConfirmation:a.requiresConfirmation })) }
      const alerts: ProactiveAlert[] = (res.proactive || []).map((a:any) => ({ id:crypto.randomUUID(), type:a.type||a.category||'info', category:a.type||a.category||'info', text:a.text, priority:a.priority??0, action:a.action?{type:a.action.type}:undefined }))
      const action = res.actions?.[0]; const suggestions: SuggestionChip[] = (res.suggestions||[]).map((s:string,i:number)=>({id:`s-${i}`,label:s}))
      set(state => ({ status: action?.requiresConfirmation ? 'executing':'result', currentIntent:res.skill||null, currentAction:action?.label||null, messages:[...state.messages,userMsg,assistantMsg], conversationContext:[...state.conversationContext,{role:'user',content:text},{role:'assistant',content:res.reply}], suggestions, proactiveAlerts:[...state.proactiveAlerts,...alerts].sort((a,b)=>b.priority-a.priority).slice(0,8), sessionId:res.sessionId || sessionId || crypto.randomUUID() }))
    } catch (err) { set(state => ({ status:'error', errorMessage:(err as Error).message||'AI request failed', messages:[...state.messages,userMsg] })) }
  },

  sendConfirmation: async (confirmed, data) => {
    const { messages, sessionId } = get(); set({ status:'thinking', errorMessage:null })
    try {
      const res = await api.aiChat(JSON.stringify({confirmed,...data}), messages.map(m=>({role:m.role,content:m.content})), {sessionId} as any)
      const msg: Message = { id:crypto.randomUUID(), role:'assistant', content:res.reply, timestamp:new Date(), skill:res.skill, actions:res.actions?.map((a:any)=>({id:a.id||crypto.randomUUID(),type:a.type,label:a.label||a.type,confidence:a.confidence??1,params:a.params,requiresConfirmation:a.requiresConfirmation})) }
      set(state=>({status:'result',currentIntent:res.skill||null,currentAction:res.actions?.[0]?.label||null,messages:[...state.messages,msg],conversationContext:[...state.conversationContext,{role:'assistant',content:res.reply}],suggestions:(res.suggestions||[]).map((s:string,i:number)=>({id:`s-${i}`,label:s})),sessionId:res.sessionId||sessionId||crypto.randomUUID()}))
    } catch(err) { set({status:'error',errorMessage:(err as Error).message||'Confirmation failed'}) }
  },

  loadProactiveAlerts: async () => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 6_000)
    try {
      // Proactive signals are optional workspace decoration; never let a slow
      // analytics/AI request stall route transitions or the user's chat.
      const res = await api.aiProactive({ signal: controller.signal }); const raw = res?.alerts || res || []; const list = Array.isArray(raw) ? raw : []
      const alerts: ProactiveAlert[] = list.map((a:any)=>({ id:String(a.id||crypto.randomUUID()), type:normalizeAlertTone(a.type||a.category||'info'), category:a.type||a.category||'info', text:a.message||a.text||'', priority:typeof a.priority==='number'?a.priority:0, action:a.action?{type:a.action.type||a.action}:undefined })).filter((a:ProactiveAlert)=>!!a.text)
      set(state=>({proactiveAlerts:[...alerts,...state.proactiveAlerts.filter(e=>!alerts.some(f=>f.text===e.text))].sort((a,b)=>b.priority-a.priority).slice(0,8)}))
    } catch { /* proactive AI must never block the workspace */ }
    finally { clearTimeout(timeout) }
  },

  startNewConversation: async (isAuthenticated, storageContext) => {
    const current = get();
    if (current.status === 'thinking' || current.status === 'executing' || current.status === 'confirmation') return;
    conversationLoadGeneration += 1;
    if (!isAuthenticated) {
      const storageScopes = new Set([storageContext?.workspaceId, storageContext?.clinicId].filter((scope): scope is string => !!scope));
      if (storageScopes.size) {
        for (const scope of storageScopes) api.clearAiSessionId('guest', scope);
      } else {
        api.clearAiSessionId('guest');
      }
      set({ messages: [], conversationContext: [], suggestions: [], currentIntent: null, currentAction: null, status: 'idle', errorMessage: null, query: '', sessionId: null });
      return;
    }

    set({ status: 'thinking', errorMessage: null });
    try {
      const created = await api.startNewAiThread();
      const sessionId = created?.sessionId || created?.data?.sessionId || created?.threadId || created?.data?.threadId;
      if (typeof sessionId !== 'string' || sessionId.length < 8) throw new Error('Сервер не вернул идентификатор нового диалога');
      api.rememberAiSessionId(sessionId, storageContext);
      set({ messages: [], conversationContext: [], suggestions: [], currentIntent: null, currentAction: null, status: 'idle', errorMessage: null, query: '', sessionId });
    } catch (error) {
      set({ status: 'error', errorMessage: error instanceof Error ? error.message : 'Не удалось создать новый диалог' });
    }
  },

  deleteConversation: async (storageContext) => {
    const sessionId = get().sessionId;
    if (!sessionId) return;
    const current = get();
    if (current.status === 'thinking' || current.status === 'executing' || current.status === 'confirmation') return;

    conversationLoadGeneration += 1;
    set({ status: 'thinking', errorMessage: null });
    try {
      const deleted = await api.deleteAiThread(sessionId);
      const nextSessionId = deleted?.nextSessionId || deleted?.sessionId || deleted?.threadId || deleted?.data?.nextSessionId || deleted?.data?.sessionId || deleted?.data?.threadId;
      const confirmed = deleted?.deleted === true || deleted?.data?.deleted === true;
      if (!confirmed || typeof nextSessionId !== 'string' || nextSessionId.length < 8) {
        throw new Error('Сервер не подтвердил удаление диалога');
      }
      api.rememberAiSessionId(nextSessionId, storageContext);
      set({ messages: [], conversationContext: [], suggestions: [], currentIntent: null, currentAction: null, status: 'idle', errorMessage: null, query: '', sessionId: nextSessionId });
    } catch (error) {
      set({ status: 'error', errorMessage: error instanceof Error ? error.message : 'Не удалось удалить диалог' });
    }
  },

  clearConversation: () => { conversationLoadGeneration += 1; set({messages:[],conversationContext:[],currentIntent:null,currentAction:null,status:'idle',errorMessage:null,query:'',sessionId:null}); },
  resetAI: () => { conversationLoadGeneration += 1; set({status:'idle',currentIntent:null,currentAction:null,messages:[],conversationContext:[],suggestions:[],proactiveAlerts:[],progress:0,errorMessage:null,query:''}); },
}))

export const useAiStore = useAIStore
