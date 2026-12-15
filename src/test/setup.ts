import '@testing-library/jest-dom/vitest'
import { vi } from 'vitest'

// happy-dom's Web Animations API rejects the finished promise when Motion
// cancels an animation during component teardown. UI unit tests do not verify
// browser animation timing, so use Motion's deterministic JS fallback.
if (typeof Element !== 'undefined') {
  Object.defineProperty(Element.prototype, 'animate', {
    configurable: true,
    value: undefined,
  })
}

// Backend modules parse env at import time. CI frontend job has no secrets —
// provide safe test defaults so pure unit tests (planEntitlements, currency, …) load.
vi.stubEnv('DATABASE_URL', 'postgresql://postgres:postgres@127.0.0.1:5432/dentvision_test')
// Secrets must be ≥32 chars to satisfy the backend env schema (config.ts).
vi.stubEnv('JWT_SECRET', 'test-jwt-secret-0000000000000000000000')
vi.stubEnv('JWT_REFRESH_SECRET', 'test-refresh-secret-000000000000000000')
vi.stubEnv('NODE_ENV', 'test')
