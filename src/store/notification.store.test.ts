import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  getAccessToken: vi.fn(),
  getNotifications: vi.fn(),
  getUnreadCount: vi.fn(),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
  getNotificationPreferences: vi.fn(),
  updateNotificationPreference: vi.fn(),
}))

vi.mock('@/utils/api', () => api)

import { useNotificationStore } from './notification.store'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

describe('workspace-aware notification loading', () => {
  beforeEach(() => {
    useNotificationStore.getState().clearNotifications()
    api.getAccessToken.mockReset().mockReturnValue('access-token')
    api.getNotifications.mockReset()
    api.getUnreadCount.mockReset()
  })

  it('does not let a slower previous-context response replace the latest notifications', async () => {
    const previousNotifications = deferred<Array<Record<string, unknown>>>()
    const previousUnread = deferred<number>()
    api.getNotifications
      .mockReturnValueOnce(previousNotifications.promise)
      .mockResolvedValueOnce([{ id: 'new', title: 'Новый кабинет', read: false }])
    api.getUnreadCount
      .mockReturnValueOnce(previousUnread.promise)
      .mockResolvedValueOnce(1)

    const store = useNotificationStore.getState()
    const previousLoad = store.loadNotifications()
    const latestLoad = store.loadNotifications()

    await latestLoad
    previousNotifications.resolve([{ id: 'old', title: 'Старый кабинет', read: false }])
    previousUnread.resolve(4)
    await previousLoad

    expect(useNotificationStore.getState().notifications.map((item) => item.id)).toEqual(['new'])
    expect(useNotificationStore.getState().unread).toBe(1)
    expect(useNotificationStore.getState().loading).toBe(false)
  })

  it('clearing notifications cancels any in-flight response', async () => {
    const pendingNotifications = deferred<Array<Record<string, unknown>>>()
    const pendingUnread = deferred<number>()
    api.getNotifications.mockReturnValueOnce(pendingNotifications.promise)
    api.getUnreadCount.mockReturnValueOnce(pendingUnread.promise)

    const pendingLoad = useNotificationStore.getState().loadNotifications()
    useNotificationStore.getState().clearNotifications()

    pendingNotifications.resolve([{ id: 'old', title: 'Старая организация', read: false }])
    pendingUnread.resolve(2)
    await pendingLoad

    expect(useNotificationStore.getState().notifications).toEqual([])
    expect(useNotificationStore.getState().unread).toBe(0)
    expect(useNotificationStore.getState().loading).toBe(false)
  })
})
