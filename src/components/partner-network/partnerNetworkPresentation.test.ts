import { describe, expect, it } from 'vitest';
import { getCurrentCounterpartyOrganizationIds } from './partnerNetworkPresentation';

describe('partner network re-invitation availability', () => {
  const connections = [
    { status: 'REQUESTED', partner: { id: 'partner-pending' }, clinic: { id: 'clinic-pending' } },
    { status: 'ACTIVE', partner: { id: 'partner-active' }, clinic: { id: 'clinic-active' } },
    { status: 'PAUSED', partner: { id: 'partner-paused' }, clinic: { id: 'clinic-paused' } },
    { status: 'REJECTED', partner: { id: 'partner-rejected' }, clinic: { id: 'clinic-rejected' } },
    { status: 'TERMINATED', partner: { id: 'partner-terminated' }, clinic: { id: 'clinic-terminated' } },
    { status: 'EXPIRED', partner: { id: 'partner-expired' }, clinic: { id: 'clinic-expired' } },
  ];

  it('blocks duplicates only for pending, active and paused partners', () => {
    expect(getCurrentCounterpartyOrganizationIds(connections, 'partner')).toEqual(new Set([
      'partner-pending',
      'partner-active',
      'partner-paused',
    ]));
  });

  it('uses the same lifecycle rules when a partner discovers clinics', () => {
    expect(getCurrentCounterpartyOrganizationIds(connections, 'clinic')).toEqual(new Set([
      'clinic-pending',
      'clinic-active',
      'clinic-paused',
    ]));
  });

  it('fails closed for unknown statuses and ignores missing counterparties', () => {
    expect(getCurrentCounterpartyOrganizationIds([
      { status: 'FUTURE_STATUS', partner: { id: 'unknown-status' } },
      { status: 'ACTIVE', partner: null },
      { status: 'TERMINATED', partner: { id: 'terminal' } },
    ], 'partner')).toEqual(new Set(['unknown-status']));
  });
});
