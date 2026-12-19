export const SUPPLIER_LEGAL_IDENTITY_FIELDS = [
  'name',
  'bin',
  'legalAddress',
  'contactPerson',
] as const;

export type SupplierLegalIdentityField = typeof SUPPLIER_LEGAL_IDENTITY_FIELDS[number];

type SupplierLegalIdentity = Record<SupplierLegalIdentityField, unknown>;
type SupplierLegalIdentityPatch = Partial<Record<SupplierLegalIdentityField, unknown>>;

function normalizeIdentityValue(value: unknown, field: SupplierLegalIdentityField): string | null {
  if (value === null || value === undefined || value === '') return null;
  const normalized = String(value).trim();
  if (field === 'bin') return normalized.replace(/\s+/g, '');
  return normalized || null;
}

/** Returns only legal identity fields whose values actually change. */
export function getChangedSupplierIdentityFields(
  current: SupplierLegalIdentity,
  patch: SupplierLegalIdentityPatch,
): SupplierLegalIdentityField[] {
  return SUPPLIER_LEGAL_IDENTITY_FIELDS.filter((field) =>
    Object.prototype.hasOwnProperty.call(patch, field)
    && normalizeIdentityValue(patch[field], field) !== normalizeIdentityValue(current[field], field),
  );
}
