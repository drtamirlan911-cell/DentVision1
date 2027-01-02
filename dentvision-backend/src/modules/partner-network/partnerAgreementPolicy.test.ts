import { describe, expect, it } from 'vitest';
import { parsePartnerAgreementTerms } from './partnerAgreementPolicy.js';

describe('partner agreement terms policy', () => {
  it('normalizes a valid KZT commercial agreement with defaults', () => {
    const parsed = parsePartnerAgreementTerms({});
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.terms).toEqual({
        currency: 'KZT',
        paymentTermDays: 0,
        commissionBps: 0,
        settlementCycle: 'ON_COMPLETION',
        fulfillmentMethod: 'PICKUP',
        standardTurnaroundValue: null,
        standardTurnaroundUnit: null,
        servicePriceOverrides: {},
        notes: null,
      });
    }
  });

  it('accepts bounded settlement, commission, SLA and service price terms', () => {
    const parsed = parsePartnerAgreementTerms({
      paymentTermDays: 30,
      commissionBps: 1250,
      settlementCycle: 'MONTHLY',
      fulfillmentMethod: 'PARTNER_DELIVERY',
      standardTurnaroundValue: 3,
      standardTurnaroundUnit: 'DAYS',
      servicePriceOverrides: { 'service-1': '125050' },
      notes: 'Доставка по согласованному графику',
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.terms.commissionBps).toBe(1250);
      expect(parsed.terms.servicePriceOverrides['service-1']).toBe('125050');
    }
  });

  it('rejects unsupported currencies and out-of-range financial values', () => {
    expect(parsePartnerAgreementTerms({ currency: 'USD' }).ok).toBe(false);
    expect(parsePartnerAgreementTerms({ paymentTermDays: 366 }).ok).toBe(false);
    expect(parsePartnerAgreementTerms({ commissionBps: 10001 }).ok).toBe(false);
    expect(parsePartnerAgreementTerms({ commissionBps: -1 }).ok).toBe(false);
  });

  it('requires standard SLA value and unit together', () => {
    expect(parsePartnerAgreementTerms({ standardTurnaroundValue: 2 }).ok).toBe(false);
    expect(parsePartnerAgreementTerms({ standardTurnaroundUnit: 'DAYS' }).ok).toBe(false);
    expect(parsePartnerAgreementTerms({ standardTurnaroundValue: 2, standardTurnaroundUnit: 'HOURS' }).ok).toBe(true);
  });

  it('rejects invalid or excessive service price overrides', () => {
    expect(parsePartnerAgreementTerms({ servicePriceOverrides: { 'service-1': '-1' } }).ok).toBe(false);
    expect(parsePartnerAgreementTerms({ servicePriceOverrides: { 'service-1': '1.25' } }).ok).toBe(false);
    const tooMany = Object.fromEntries(Array.from({ length: 101 }, (_, index) => ['service-' + index, '100']));
    expect(parsePartnerAgreementTerms({ servicePriceOverrides: tooMany }).ok).toBe(false);
  });

  it('rejects unknown properties and excessive notes', () => {
    expect(parsePartnerAgreementTerms({ acceptedByOrganizationId: 'forged-org' }).ok).toBe(false);
    expect(parsePartnerAgreementTerms({ notes: 'x'.repeat(3001) }).ok).toBe(false);
  });
});
