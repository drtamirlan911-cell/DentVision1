import { parseSupplierDocumentInput } from '../supplier-workspace/supplierDocument.js';

export type SupplierDocumentVerification = {
  verified: boolean;
  type?: string;
  url?: string;
};

/**
 * A supplier may be verified only when it has at least one submitted document,
 * every document is explicitly approved, and every stored document still
 * satisfies the current type/HTTPS-link contract.
 */
export function areSupplierDocumentsVerified(
  documents: readonly SupplierDocumentVerification[],
): boolean {
  return documents.length > 0 && documents.every((document) =>
    document.verified === true
    && parseSupplierDocumentInput({ type: document.type, url: document.url }).ok,
  );
}
