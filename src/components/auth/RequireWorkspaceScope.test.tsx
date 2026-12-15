import { describe, expect, it } from 'vitest'
import { workspaceScopeAllowed } from './RequireWorkspaceScope'

describe('workspaceScopeAllowed', () => {
  const makeUser = (organizationType: string) =>
    ({ id: 'u1', email: 'u@example.com', organizationType }) as Parameters<typeof workspaceScopeAllowed>[0]

  it('allows the matching diagnostic-center workspace', () => {
    expect(workspaceScopeAllowed(makeUser('DIAGNOSTIC_CENTER'), 'OWNER', 'DIAGNOSTIC_CENTER', 'DIAGNOSTIC_CENTER')).toBe(true)
  })

  it('allows the matching laboratory workspace', () => {
    expect(workspaceScopeAllowed(makeUser('LABORATORY'), 'OWNER', 'LABORATORY', 'LABORATORY')).toBe(true)
  })

  it('allows medical and dental laboratory aliases through the shared laboratory route', () => {
    for (const scope of ['MEDICAL_LAB', 'MEDICAL_LABORATORY', 'DENTAL_LAB', 'DENTAL_LABORATORY']) {
      expect(workspaceScopeAllowed(makeUser(scope), 'OWNER', 'LABORATORY', scope), scope).toBe(true)
    }
  })

  it('allows the matching Academy owner workspace', () => {
    expect(workspaceScopeAllowed(makeUser('ACADEMY'), 'OWNER', 'ACADEMY', 'ACADEMY')).toBe(true)
  })

  it('rejects a clinic from partner and Academy workspaces', () => {
    expect(workspaceScopeAllowed(makeUser('CLINIC'), 'OWNER', 'DIAGNOSTIC_CENTER')).toBe(false)
    expect(workspaceScopeAllowed(makeUser('CLINIC'), 'OWNER', 'LABORATORY')).toBe(false)
    expect(workspaceScopeAllowed(makeUser('CLINIC'), 'OWNER', 'ACADEMY')).toBe(false)
  })

  it('does not allow a lecturer to enter the Academy owner workspace without an active Academy selection', () => {
    expect(workspaceScopeAllowed(makeUser('LECTURER'), 'OWNER', 'ACADEMY')).toBe(false)
    expect(workspaceScopeAllowed(makeUser('LECTURER'), 'OWNER', 'ACADEMY', 'LECTURER')).toBe(false)
  })

  it('never treats the legacy profile organizationType as an active selection', () => {
    expect(workspaceScopeAllowed(makeUser('ACADEMY'), 'OWNER', 'ACADEMY')).toBe(false)
    expect(workspaceScopeAllowed(makeUser('DIAGNOSTIC_CENTER'), 'OWNER', 'DIAGNOSTIC_CENTER')).toBe(false)
    expect(workspaceScopeAllowed(makeUser('LABORATORY'), 'OWNER', 'LABORATORY')).toBe(false)
  })

  it('uses the explicitly active organization when the profile has a stale organization type', () => {
    expect(workspaceScopeAllowed(makeUser('CLINIC'), 'OWNER', 'ACADEMY', 'ACADEMY')).toBe(true)
    expect(workspaceScopeAllowed(makeUser('ACADEMY'), 'OWNER', 'DIAGNOSTIC_CENTER', 'DIAGNOSTIC_CENTER')).toBe(true)
  })

  it('rejects a route that does not match the explicitly active organization', () => {
    expect(workspaceScopeAllowed(makeUser('ACADEMY'), 'OWNER', 'DIAGNOSTIC_CENTER', 'CLINIC')).toBe(false)
    expect(workspaceScopeAllowed(makeUser('DENTAL_LAB'), 'OWNER', 'DIAGNOSTIC_CENTER', 'DENTAL_LAB')).toBe(false)
    expect(workspaceScopeAllowed(makeUser('DIAGNOSTIC_CENTER'), 'OWNER', 'LABORATORY', 'DIAGNOSTIC_CENTER')).toBe(false)
  })

  it('allows superadmin to inspect partner and Academy workspaces', () => {
    expect(workspaceScopeAllowed(makeUser('CLINIC'), 'SUPERADMIN', 'DIAGNOSTIC_CENTER')).toBe(true)
    expect(workspaceScopeAllowed(makeUser('CLINIC'), 'SUPERADMIN', 'LABORATORY')).toBe(true)
    expect(workspaceScopeAllowed(makeUser('CLINIC'), 'SUPERADMIN', 'ACADEMY')).toBe(true)
  })
})
