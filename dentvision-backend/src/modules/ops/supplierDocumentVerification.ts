export type SupplierDocumentVerification = { verified: boolean };

/** A supplier may be verified only when it has at least one submitted document and every submitted document is approved. */
export function areSupplierDocumentsVerified(
  documents: readonly SupplierDocumentVerification[],
): boolean {
  return documents.length > 0 && documents.every((document) => document.verified === true);
}
