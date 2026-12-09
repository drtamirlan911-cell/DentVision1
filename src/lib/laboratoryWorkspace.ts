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
    .filter(Boolean);

  const scopedRoles = parseRoles(identity.roleKey);
  const fallbackRoles = parseRoles(identity.effectiveRole);
  const explicitRoleKind = (roles: string[]): LaboratoryWorkspaceKind | null => {
    // Legacy dental-lab memberships may carry a mixed role list containing
    // medical_lab_technician as well as dental_technician. That compatibility
    // payload is dental only when it comes from the scoped membership itself.
    if (roles.some((role) => role.startsWith('dental_lab_')
      || ['dental_technician', 'cad_designer', 'ceramist', 'orthodontic_technician', 'qc_specialist', 'lab_coordinator'].includes(role))) {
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

  // A route query is a compatibility hint only when no scoped membership role
  // has been supplied. It must not let a generic owner change their vertical.
  if (scopedRoles.length > 0) {
    return organizationType === 'LABORATORY' ? 'generic' : 'generic';
  }

  const fallbackKind = explicitRoleKind(fallbackRoles);
  if (fallbackKind) return fallbackKind;

  if (identity.workspaceParam === 'medical-lab') return 'medical';
  if (identity.workspaceParam === 'dental-lab') return 'dental';

  if (organizationType === 'LABORATORY') return 'generic';
  return 'generic';
}
