import { useEffect, useRef } from 'react'
import { apiRequest, apiRequestOptional } from '@/utils/api'
import { useAIStore } from '@/store/ai.store'
import { useAuth } from '@/store/auth.store'
import { useWorkspaceStore } from '@/store/workspace.store'

type StoredMessage = {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  timestamp: Date
}

const WORKSPACE_SESSION_PREFIX = 'dv_ai_workspace_session_v1'
const CLINIC_SESSION_PREFIX = 'dv_ai_session'

// React StrictMode intentionally replays effect setup/cleanup in development.
// Keep one in-flight server thread creation per authenticated workspace so a
// replay or rapid remount cannot create orphaned durable AISession rows.
const workspaceThreadCreations = new Map<string, Promise<string | null>>()

function getOrCreateWorkspaceThread(
  storageKey: string,
  payload: { workspaceId: string; workspaceType?: string; workspaceName?: string; workspaceRole?: string },
): Promise<string | null> {
  try {
    const existing = localStorage.getItem(storageKey)
    if (existing) return Promise.resolve(existing)
  } catch { /* storage may be unavailable */ }

  const inFlight = workspaceThreadCreations.get(storageKey)
  if (inFlight) return inFlight

  const creation = apiRequest('/api/ai/threads/new', {
    method: 'POST',
    body: JSON.stringify(payload),
  }).then((created) => {
    const sessionId = String(
      created?.sessionId || created?.data?.sessionId || created?.threadId || created?.data?.threadId || '',
    ) || null
    // Persist the workspace-bound result even if the effect instance that
    // initiated the request was cleaned up during StrictMode replay.
    if (sessionId) {
      try { localStorage.setItem(storageKey, sessionId) } catch { /* ignore */ }
    }
    return sessionId
  })

  workspaceThreadCreations.set(storageKey, creation)
  void creation.then(
    () => { if (workspaceThreadCreations.get(storageKey) === creation) workspaceThreadCreations.delete(storageKey) },
    () => { if (workspaceThreadCreations.get(storageKey) === creation) workspaceThreadCreations.delete(storageKey) },
  )
  return creation
}

function workspaceSessionKey(userId: string, workspaceId: string): string {
  return `${WORKSPACE_SESSION_PREFIX}_${userId}_${workspaceId}`
}

function clinicSessionKey(userId: string, clinicId?: string | null): string {
  return `${CLINIC_SESSION_PREFIX}_${userId}_${clinicId || 'none'}`
}

function normaliseMessages(raw: unknown): StoredMessage[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((m: any) => m?.role === 'user' || m?.role === 'assistant' || m?.role === 'system')
    .map((m: any) => ({
      id: String(m.id || `restored-${Date.now()}-${Math.random()}`),
      role: m.role,
      content: String(m.content || ''),
      timestamp: new Date(m.timestamp || m.createdAt || Date.now()),
    }))
    .filter((m) => m.content.trim())
}

/**
 * Durable AI conversation synchronisation.
 *
 * AISession/AIMessage remain the server source of truth. The client keeps a
 * durable session id per workspace and switches the legacy canonical AI key
 * whenever the active workspace changes. This makes existing aiChat callers
 * automatically address the correct conversation without duplicating the API.
 *
 * Security invariant: if the workspace transcript cannot be resolved, the
 * client clears the visible transcript instead of falling back to another
 * workspace's conversation.
 */
export function AIConversationSync() {
  const { isAuthenticated, user } = useAuth()
  const activeWorkspace = useWorkspaceStore((s) => s.activeWorkspace)
  const setMessagesIfGenerationCurrent = useAIStore((s) => s.setMessagesIfGenerationCurrent)
  const loadProactiveAlerts = useAIStore((s) => s.loadProactiveAlerts)
  const hydratedWorkspace = useRef<string | null>(null)
  const loadingWorkspace = useRef<string | null>(null)

  useEffect(() => {
    if (!isAuthenticated || !user?.id || !activeWorkspace?.id) return

    const workspaceId = activeWorkspace.id
    if (loadingWorkspace.current === workspaceId) return
    if (hydratedWorkspace.current === workspaceId) return

    loadingWorkspace.current = workspaceId
    const clinicId = (user as any)?.clinicId as string | null
    const storageKey = workspaceSessionKey(user.id, workspaceId)
    const generation = useAIStore.getState().getConversationLoadGeneration()
    let cancelled = false
    let historyController: AbortController | null = null
    const isCurrent = () => !cancelled
      && useAIStore.getState().getConversationLoadGeneration() === generation

    const activate = async () => {
      let sessionId: string | null = null
      try {
        sessionId = localStorage.getItem(storageKey)
      } catch { /* storage may be unavailable */ }

      if (!isCurrent()) return

      if (!sessionId) {
        try {
          sessionId = await getOrCreateWorkspaceThread(storageKey, {
            workspaceId,
            workspaceType: activeWorkspace.scopeType,
            workspaceName: activeWorkspace.name,
            workspaceRole: activeWorkspace.roleLabel,
          })
          if (!isCurrent()) return
        } catch {
          if (!isCurrent()) return
          sessionId = null
        }
      }

      if (!isCurrent()) return

      if (sessionId) {
        // aiChat() reads this stable key when no explicit sessionId is supplied.
        // The clinic id comes from authenticated user state, never from workspace metadata.
        try {
          localStorage.setItem(clinicSessionKey(user.id, clinicId), sessionId)
        } catch { /* ignore */ }
      }

      // The workspace history endpoint is an independent hydrator. Its response
      // must be discarded if a new thread, deletion, reset or workspace switch
      // invalidated this generation while the request was in flight.
      let messages: StoredMessage[] = []
      if (sessionId) {
        const controller = new AbortController()
        historyController = controller
        const historyTimeout = setTimeout(() => controller.abort(), 8_000)
        try {
          // Transcript hydration is a convenience read, not a workspace gate.
          // Bound it so a slow history service cannot keep navigation/E2E busy.
          const history = await apiRequestOptional('/api/ai/history', { signal: controller.signal })
          if (!isCurrent()) return
          const sessions = Array.isArray(history) ? history : history?.data || []
          const selected = Array.isArray(sessions)
            ? sessions.find((s: any) => String(s?.id || '') === sessionId)
            : null
          messages = normaliseMessages(selected?.messages)
        } catch {
          if (!isCurrent()) return
          messages = []
        } finally {
          clearTimeout(historyTimeout)
          if (historyController === controller) historyController = null
        }
      }

      if (!setMessagesIfGenerationCurrent(messages as any, generation)) return
      hydratedWorkspace.current = workspaceId
    }

    void activate().finally(() => {
      if (!cancelled && loadingWorkspace.current === workspaceId) loadingWorkspace.current = null
    })

    return () => {
      cancelled = true
      historyController?.abort()
      if (loadingWorkspace.current === workspaceId) loadingWorkspace.current = null
    }
  }, [activeWorkspace, isAuthenticated, setMessagesIfGenerationCurrent, user])

  useEffect(() => {
    if (!isAuthenticated) return
    void loadProactiveAlerts()

    // A document becomes hidden immediately before full-page navigation or
    // tab suspension. Starting a cross-origin fetch in that state makes WebKit
    // report an access-control failure when the browser cancels the request.
    // Refresh only while visible; focus/visibility restoration will refresh it
    // when the user returns, without creating work that is about to be aborted.
    const refresh = () => {
      if (document.visibilityState !== 'visible') return
      void loadProactiveAlerts()
    }
    const interval = window.setInterval(refresh, 30_000)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('dentvision:workspace-switched', refresh)

    return () => {
      window.clearInterval(interval)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('dentvision:workspace-switched', refresh)
    }
  }, [isAuthenticated, loadProactiveAlerts])

  return null
}