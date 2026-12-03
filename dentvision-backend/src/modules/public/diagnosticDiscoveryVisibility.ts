/**
 * Public diagnostic discovery only lists centers with at least one currently
 * active, patient-selectable study. The route supplies active studies from the
 * database; this predicate has no authentication or patient-data dependency.
 */
export function hasPublicDiagnosticStudies(center: { studies?: readonly unknown[] | null }): boolean {
  return Array.isArray(center.studies) && center.studies.length > 0;
}
