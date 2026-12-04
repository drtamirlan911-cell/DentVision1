import { describe, expect, it } from 'vitest'
import {
  getTokenClinicId,
  getTokenContext,
  hasWorkspaceIdentityClaims,
  isExplicitGlobalWorkspaceToken,
  normalizeWorkspaceScopeType,
} from './authTokenContext'

function tokenFor(claims: Record<string, unknown>): string {
  const payload = btoa(JSON.stringify(claims))
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
  return `header.${payload}.signature`
}

describe('auth token context helpers', () => {
  it('decodes URL-safe JWT payload claims without trusting the token header', () => {
    const token = tokenFor({ clinicId: 'clinic-1', organizationId: 'org-1', role: 'OWNER' })
    expect(getTokenContext(token)).toMatchObject({ clinicId: 'clinic-1', organizationId: 'org-1', role: 'OWNER' })
    expect(getTokenClinicId(token)).toBe('clinic-1')
    expect(hasWorkspaceIdentityClaims(token)).toBe(true)
  })

  it('treats an explicit global workspace claim separately from a missing identity', () => {
    expect(isExplicitGlobalWorkspaceToken(tokenFor({ globalContext: true }))).toBe(true)
    expect(isExplicitGlobalWorkspaceToken(tokenFor({ role: 'STUDENT' }))).toBe(false)
    expect(hasWorkspaceIdentityClaims(tokenFor({ role: 'STUDENT' }))).toBe(false)
  })

  it('normalizes legacy organization type aliases before context matching', () => {
    expect(normalizeWorkspaceScopeType('SUPPLIER_COMPANY')).toBe('SUPPLIER')
    expect(normalizeWorkspaceScopeType('DENTAL_LABORATORY')).toBe('LABORATORY')
    expect(normalizeWorkspaceScopeType('MEDICAL_LAB')).toBe('LABORATORY')
    expect(normalizeWorkspaceScopeType('DIAGNOSTIC_CENTER')).toBe('DIAGNOSTIC_CENTER')
  })

  it('fails closed for absent or malformed JWT payloads', () => {
    expect(getTokenContext(null)).toEqual({})
    expect(getTokenContext('not-a-jwt')).toEqual({})
    expect(getTokenContext('header.not-json.signature')).toEqual({})
    expect(getTokenClinicId('header.not-json.signature')).toBeNull()
    expect(hasWorkspaceIdentityClaims('header.not-json.signature')).toBe(false)
  })
})
