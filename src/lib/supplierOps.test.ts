import { describe, expect, it } from 'vitest';
import {
  normalizeSupplierOpsStatus,
  serializeSupplierOpsStatus,
  supplierDocumentsReadyForVerification,
} from './supplierOps';

describe('supplier Platform Ops status normalization', () => {
  it('maps Prisma enum values into the visual status keys', () => {
    expect(normalizeSupplierOpsStatus('documents_review')).toBe('DOCUMENTS_REVIEW');
    expect(normalizeSupplierOpsStatus('verified')).toBe('VERIFIED');
    expect(normalizeSupplierOpsStatus(' OFFICIAL_PARTNER ')).toBe('OFFICIAL_PARTNER');
  });

  it('serializes dashboard transition values back to Prisma enum values', () => {
    expect(serializeSupplierOpsStatus('VERIFIED')).toBe('verified');
    expect(serializeSupplierOpsStatus('DOCUMENTS_REVIEW')).toBe('documents_review');
  });

  it('allows VERIFIED only when at least one submitted document exists and all are checked', () => {
    expect(supplierDocumentsReadyForVerification([])).toBe(false);
    expect(supplierDocumentsReadyForVerification([{ verified: true }, { verified: false }])).toBe(false);
    expect(supplierDocumentsReadyForVerification([{ verified: true }, { verified: true }])).toBe(true);
    expect(supplierDocumentsReadyForVerification([{ verified: 'true' }])).toBe(false);
    expect(supplierDocumentsReadyForVerification(null)).toBe(false);
  });
});
