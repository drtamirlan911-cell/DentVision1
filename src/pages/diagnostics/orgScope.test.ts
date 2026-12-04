import { describe, expect, it } from 'vitest'
import { resolveDiagnosticsOrgScope } from './orgScope'

describe('diagnostics organization scope', () => {
  it('uses the active clinic context for outgoing referrals', () => {
    expect(resolveDiagnosticsOrgScope({ scopeType: 'CLINIC', scopeId: 'clinic-1' })).toEqual({
      clinicId: 'clinic-1',
      orgKind: null,
      orgId: '',
    })
  })

  it('uses the active diagnostic-centre context for incoming work', () => {
    expect(resolveDiagnosticsOrgScope({ scopeType: 'DIAGNOSTIC_CENTER', scopeId: 'center-1' })).toEqual({
      clinicId: '',
      orgKind: 'CENTER',
      orgId: 'center-1',
    })
  })

  it('uses the active laboratory context for incoming work', () => {
    expect(resolveDiagnosticsOrgScope({ scopeType: 'LABORATORY', scopeId: 'lab-1' })).toEqual({
      clinicId: '',
      orgKind: 'LAB',
      orgId: 'lab-1',
    })
  })

  it.each(['LABORATORY', 'MEDICAL_LAB', 'MEDICAL_LABORATORY', 'DENTAL_LAB', 'DENTAL_LABORATORY'])(
    'uses the same receiving-organization scope for %s',
    (scopeType) => {
      expect(resolveDiagnosticsOrgScope({ scopeType, scopeId: 'partner-lab-1' })).toEqual({
        clinicId: '',
        orgKind: 'LAB',
        orgId: 'partner-lab-1',
      });
    },
  )

  it('fails closed when there is no selected workspace', () => {
    expect(resolveDiagnosticsOrgScope(null)).toEqual({ clinicId: '', orgKind: null, orgId: '' })
  })
})
