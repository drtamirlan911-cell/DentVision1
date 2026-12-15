export type LaboratoryWorkspaceKind = 'medical' | 'dental' | 'generic';

export interface LaboratoryWorkspaceIdentity {
  workspaceParam?: string | null;
  roleKey?: string | null;
  effectiveRole?: string | null;
  organizationType?: string | null;
}

/**
 * Resolve the laboratory UI from the scoped membership first.
 *
 * Both dental and medical laboratories currently share the LABORATORY
 * organization type and map to legacy JWT roles such as OWNER. The
 * organization-scoped PersonRole key is therefore the authoritative UI
 * discriminator; route hints and legacy claims are compatibility fallbacks.
 */
export function resolveLaboratoryWorkspaceKind(identity: LaboratoryWorkspaceIdentity): LaboratoryWorkspaceKind {
  const parseRoles = (value?: string | null) => String(value || '')
    .split(',')
    .map((role) => role.trim().toLowerCase())
    // Support scoped IAM keys in both canonical underscore and legacy dotted forms.
    .map((role) => role.replace(/^(medical_lab|dental_lab)\.(.+)$/, '$1_$2'))
    .filter(Boolean);

  const scopedRoles = parseRoles(identity.roleKey);
  const fallbackRoles = parseRoles(identity.effectiveRole);
  const explicitRoleKind = (roles: string[]): LaboratoryWorkspaceKind | null => {
    // Legacy dental-lab memberships may carry a mixed role list containing
    // medical_lab_technician as well as dental_technician. That compatibility
    // payload is dental only when it comes from the scoped membership itself.
    if (roles.some((role) => role.startsWith('dental_lab_')
      || ['dental_technician', 'cad_designer', 'ceramist', 'orthodontic_technician', 'qc_specialist', 'lab_coordinator', 'lab_finance'].includes(role))) {
      return 'dental';
    }
    if (roles.some((role) => role === 'lab_diagnostic' || role.startsWith('medical_lab_'))) {
      return 'medical';
    }
    return null;
  };

  // The active organization membership is authoritative. A global effective
  // role from another organization must never override an existing scoped role.
  const scopedKind = explicitRoleKind(scopedRoles);
  if (scopedKind) return scopedKind;

  const organizationType = String(identity.organizationType || '').trim().toUpperCase();
  if (organizationType === 'MEDICAL_LAB' || organizationType === 'MEDICAL_LABORATORY') {
    return 'medical';
  }
  if (organizationType === 'DENTAL_LAB' || organizationType === 'DENTAL_LABORATORY') {
    return 'dental';
  }

  // A route query is a compatibility hint only when the active membership
  // has no scoped role at all. A generic scoped role and a stale global role
  // must never choose the vertical for a shared LABORATORY organization.
  if (scopedRoles.length > 0) return 'generic';

  if (identity.workspaceParam === 'medical-lab') return 'medical';
  if (identity.workspaceParam === 'dental-lab') return 'dental';

  // LABORATORY is the shared legacy organization type. Without a scoped
  // medical/dental role or an explicit route hint, stay on the safe profile
  // clarification screen rather than using a potentially stale global role.
  if (organizationType === 'LABORATORY') return 'generic';

  const fallbackKind = explicitRoleKind(fallbackRoles);
  if (fallbackKind) return fallbackKind;

  return 'generic';
}
