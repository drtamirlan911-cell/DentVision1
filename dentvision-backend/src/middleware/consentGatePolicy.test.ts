import { describe, expect, it } from 'vitest';
import { isConsentGateBypassPath, shouldEnforceConsentGate } from './consentGatePolicy.js';

describe('consent gate policy', () => {
  it('allows only the consent and identity-recovery endpoints before acceptance', () => {
    expect(isConsentGateBypassPath('/api/compliance/consents')).toBe(true);
    expect(isConsentGateBypassPath('/api/compliance/consents/required?portal=patient')).toBe(true);
    expect(isConsentGateBypassPath('/api/compliance/consents/required/')).toBe(true);
    expect(isConsentGateBypassPath('/api/auth/me')).toBe(true);
    expect(isConsentGateBypassPath('/api/auth/switch-clinic', 'POST')).toBe(true);
    expect(isConsentGateBypassPath('/api/iam/permissions')).toBe(true);
    expect(isConsentGateBypassPath('/api/iam/types')).toBe(true);
    expect(isConsentGateBypassPath('/api/iam/join-by-invite', 'POST')).toBe(true);
    expect(isConsentGateBypassPath('/api/compliance/consents/history')).toBe(true);
    expect(isConsentGateBypassPath('/api/organizations/self-service', 'POST')).toBe(true);
    expect(isConsentGateBypassPath('/api/organizations/me/legal', 'POST')).toBe(true);
    expect(isConsentGateBypassPath('/api/organizations/me', 'GET')).toBe(true);
    expect(isConsentGateBypassPath('/api/organizations/me', 'PATCH')).toBe(false);
    expect(isConsentGateBypassPath('/api/organizations/me/verification', 'POST')).toBe(true);
    expect(isConsentGateBypassPath('/api/patient-portal/ai/consent', 'POST')).toBe(true);
    expect(isConsentGateBypassPath('/api/patients')).toBe(false);
    expect(isConsentGateBypassPath('/api/partner-network')).toBe(false);
  });

  it('allows only the patient status and no-record marker before consent', () => {
    expect(isConsentGateBypassPath('/api/patient-portal/consents/required', 'GET')).toBe(true);
    expect(isConsentGateBypassPath('/api/patient-portal/me', 'GET')).toBe(true);
    expect(isConsentGateBypassPath('/api/patient-portal/me', 'POST')).toBe(false);
    expect(isConsentGateBypassPath('/api/patient-portal/medical-history', 'GET')).toBe(false);
  });

  it('allows patient identity linking and organisation legal review without opening medical data', () => {
    expect(isConsentGateBypassPath('/api/patient-portal/claim', 'POST')).toBe(true);
    expect(isConsentGateBypassPath('/api/patient-portal/link', 'POST')).toBe(true);
    expect(isConsentGateBypassPath('/api/patient-portal/clinics', 'GET')).toBe(true);
    expect(isConsentGateBypassPath('/api/patient-portal/me', 'POST')).toBe(false);

    expect(isConsentGateBypassPath('/api/partner/legal/onboard', 'POST')).toBe(true);
    expect(isConsentGateBypassPath('/api/partner/legal/documents', 'GET')).toBe(true);
    expect(isConsentGateBypassPath('/api/partner/legal/documents/doc-1', 'GET')).toBe(true);
    expect(isConsentGateBypassPath('/api/partner/legal/documents/doc-1/sign', 'POST')).toBe(true);
    expect(isConsentGateBypassPath('/api/partner/legal/documents/doc-1/export', 'GET')).toBe(true);

    expect(isConsentGateBypassPath('/api/partner/legal/documents', 'POST')).toBe(false);
    expect(isConsentGateBypassPath('/api/partner/legal/documents/doc-1/sign', 'GET')).toBe(false);
    expect(isConsentGateBypassPath('/api/partner/legal/documents/doc-1/anything', 'GET')).toBe(false);
    expect(isConsentGateBypassPath('/api/organizations/self-service', 'GET')).toBe(false);
    expect(isConsentGateBypassPath('/api/auth/switch-clinic', 'GET')).toBe(false);
  });

  it('allows requesters to create and follow their own support/privacy tickets before consent', () => {
    expect(isConsentGateBypassPath('/api/support/mine', 'GET')).toBe(true);
    expect(isConsentGateBypassPath('/api/support/tickets', 'POST')).toBe(true);
    expect(isConsentGateBypassPath('/api/support/tickets/ticket-1', 'GET')).toBe(true);
    expect(isConsentGateBypassPath('/api/support/tickets/ticket-1/messages', 'POST')).toBe(true);
    expect(isConsentGateBypassPath('/api/support/queue', 'GET')).toBe(false);
    expect(isConsentGateBypassPath('/api/support/tickets', 'GET')).toBe(false);
    expect(isConsentGateBypassPath('/api/support/tickets/ticket-1', 'PATCH')).toBe(false);
  });

  it('enforces consent for customer and partner workspaces', () => {
    expect(shouldEnforceConsentGate('PATIENT', '/api/patient-portal')).toBe(true);
    expect(shouldEnforceConsentGate('OWNER', '/api/patients')).toBe(true);
    expect(shouldEnforceConsentGate('STUDENT', '/api/diagnostics')).toBe(true);
  });

  it('does not trap platform governance users in customer click-wrap', () => {
    expect(shouldEnforceConsentGate('SUPERADMIN', '/api/patients')).toBe(false);
    expect(shouldEnforceConsentGate('PLATFORM_OWNER', '/api/organizations')).toBe(false);
  });
});
