import { create } from 'zustand'
import * as api from '@/utils/api'

interface Notification {
  id: string
  type: string
  title: string
  message: string
  read: boolean
  createdAt: string
  actionUrl?: string
}

interface NotificationState {
  notifications: Notification[]
  unread: number
  loading: boolean
  preferences: Array<{ type: string; enabled: boolean }>
  loadNotifications: () => Promise<void>
  markAsRead: (id: string) => Promise<void>
  markAllAsRead: () => Promise<void>
  loadPreferences: () => Promise<void>
  updatePreference: (type: string, enabled: boolean) => Promise<void>
  clearNotifications: () => void
}

let notificationLoadGeneration = 0

function mapNotification(n: any): Notification {
  const title = n.title || n.message || ''
  const message = n.title && n.message && n.message !== n.title ? n.message : (n.body || '')
  return {
    id: n.id,
    type: n.type || n.category || 'system',
    title,
    message,
    read: n.read ?? false,
    createdAt: n.createdAt || new Date().toISOString(),
    actionUrl: n.link || n.actionUrl || undefined,
  }
}

export const useNotificationStore = create<NotificationState>((set, get) => ({
  notifications: [],
  unread: 0,
  loading: false,
  preferences: [],

  loadNotifications: async () => {
    const generation = ++notificationLoadGeneration
    if (!api.getAccessToken()) {
      set({ notifications: [], unread: 0, loading: false })
      return
    }
    set({ loading: true })
    try {
      const [notifications, unread] = await Promise.all([
        api.getNotifications({ limit: 50 }),
        api.getUnreadCount(),
      ])
      // A slower request from the previous workspace must never overwrite the
      // result fetched after the active IAM context has changed.
      if (generation !== notificationLoadGeneration) return
      set({
        notifications: (notifications || []).map(mapNotification),
        unread,
        loading: false,
      })
    } catch {
      if (generation === notificationLoadGeneration) set({ loading: false })
    }
  },

  clearNotifications: () => {
    notificationLoadGeneration += 1
    set({ notifications: [], unread: 0, loading: false })
  },

  markAsRead: async (id) => {
    try {
      await api.markNotificationRead(id)
      set((state) => ({
        notifications: state.notifications.map((n) =>
          n.id === id ? { ...n, read: true } : n
        ),
        unread: Math.max(0, state.unread - 1),
      }))
    } catch {
      // silently fail
    }
  },

  markAllAsRead: async () => {
    try {
      await api.markAllNotificationsRead()
      set((state) => ({
        notifications: state.notifications.map((n) => ({ ...n, read: true })),
        unread: 0,
      }))
    } catch {
      // silently fail
    }
  },

  loadPreferences: async () => {
    try {
      const prefs = await api.getNotificationPreferences()
      set({ preferences: prefs })
    } catch {
      // silently fail
    }
  },

  updatePreference: async (type, enabled) => {
    try {
      await api.updateNotificationPreference(type, enabled)
      set((state) => ({
        preferences: state.preferences.some((p) => p.type === type)
          ? state.preferences.map((p) => (p.type === type ? { ...p, enabled } : p))
          : [...state.preferences, { type, enabled }],
      }))
    } catch {
      // silently fail
    }
  },
}))
