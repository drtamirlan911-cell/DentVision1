export function normalizeSupplierOpsStatus(value: unknown): string {
  return String(value ?? '').trim().toUpperCase();
}

export function supplierDocumentsReadyForVerification(value: unknown): boolean {
  return Array.isArray(value)
    && value.length > 0
    && value.every((document) => Boolean(document && typeof document === 'object' && (document as { verified?: unknown }).verified === true));
}

export function serializeSupplierOpsStatus(value: unknown): string {
  return String(value ?? '').trim().toLowerCase();
}
