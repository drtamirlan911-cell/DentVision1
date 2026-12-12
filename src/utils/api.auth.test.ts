import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearTokens, login, setTokens } from './api'

function jsonResponse(status: number, body: unknown) {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  } as Response
}

describe('authentication API errors', () => {
  afterEach(() => {
    clearTokens()
    vi.unstubAllGlobals()
  })

  it('preserves the login error instead of attempting to refresh a session', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(401, {
      ok: false,
      error: 'Неверный логин или пароль',
    }))
    vi.stubGlobal('fetch', fetchMock)
    setTokens(null, null)

    await expect(login('person@example.com', 'incorrect')).rejects.toThrow('Неверный логин или пароль')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toContain('/api/auth/login')
  })
})
