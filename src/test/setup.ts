import '@testing-library/jest-dom/vitest'
import { vi } from 'vitest'

// happy-dom rejects Animation.finished with AbortError when Motion cancels
// an animation during teardown. Cancellation is expected; observe only that
// rejection so Vitest does not report it as an unhandled promise rejection.
if (typeof Animation !== 'undefined') {
  const originalCancel = Animation.prototype.cancel
  Animation.prototype.cancel = function (this: Animation, ...args: Parameters<typeof originalCancel>) {
    const finished = this.finished
    const result = originalCancel.apply(this, args)
    void finished.catch((error: unknown) => {
      if ((error as { name?: string } | null)?.name !== 'AbortError') throw error
    })
    return result
  }
}

// Backend modules parse env at import time. CI frontend job has no secrets —
// provide safe test defaults so pure unit tests (planEntitlements, currency, …) load.
vi.stubEnv('DATABASE_URL', 'postgresql://postgres:postgres@127.0.0.1:5432/dentvision_test')
// Secrets must be ≥32 chars to satisfy the backend env schema (config.ts).
vi.stubEnv('JWT_SECRET', 'test-jwt-secret-0000000000000000000000')
vi.stubEnv('JWT_REFRESH_SECRET', 'test-refresh-secret-000000000000000000')
vi.stubEnv('NODE_ENV', 'test')
