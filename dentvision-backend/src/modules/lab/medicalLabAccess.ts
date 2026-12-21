import { permissionsSatisfy } from '../../lib/permissions.js';

export type MedicalLabCapability =
  | 'specimen.collect'
  | 'specimen.receive'
  | 'order.read'
  | 'order.process'
  | 'order.cancel'
  | 'order.assign'
  | 'result.write'
  | 'result.verify'
  | 'result.interpret'
  | 'quality.perform'
  | 'finance.read'
  | 'finance.manage'
  | 'staff.read'
  | 'staff.write'
  | 'staff.manage'
  | 'intake.read'
  | 'intake.manage'
  | 'intake.configure';

const ROLE_CAPABILITIES: Record<string, readonly MedicalLabCapability[]> = {
  medical_lab_owner: ['order.read', 'specimen.collect', 'specimen.receive', 'order.process', 'order.cancel', 'order.assign', 'quality.perform', 'finance.read', 'finance.manage', 'staff.read', 'staff.write', 'staff.manage', 'intake.read', 'intake.manage', 'intake.configure'],
  medical_lab_admin: ['order.read', 'specimen.collect', 'specimen.receive', 'order.process', 'order.cancel', 'order.assign', 'quality.perform', 'finance.read', 'staff.read', 'staff.write', 'intake.read', 'intake.manage', 'intake.configure'],
  medical_lab_manager: ['order.read', 'specimen.collect', 'specimen.receive', 'order.process', 'order.cancel', 'order.assign', 'quality.perform', 'finance.read', 'staff.read', 'intake.read', 'intake.manage'],
  medical_lab_reception: ['order.read', 'specimen.collect', 'specimen.receive', 'order.cancel', 'finance.read', 'intake.read', 'intake.manage'],
  medical_lab_technician: ['order.read', 'specimen.collect', 'specimen.receive', 'order.process', 'result.write'],
  medical_lab_validator: ['order.read', 'result.verify'],
  medical_lab_doctor: ['order.read', 'result.interpret'],
  medical_lab_quality: ['order.read', 'quality.perform'],
  medical_lab_finance: ['finance.read', 'finance.manage'],
};

/**
 * Capabilities are derived from canonical, organization-scoped PersonRole keys.
 * The generic JWT role (OWNER/ADMIN/LAB) is not enough to authorize laboratory
 * result entry, quality sign-off or clinical validation.
 */
export function medicalLabRoleAllows(
  roleKeys: readonly string[],
  capability: MedicalLabCapability,
): boolean {
  return roleKeys.some((key) => (ROLE_CAPABILITIES[String(key || '').trim().toLowerCase()] || []).includes(capability));
}

/**
 * IAM permissions required by each medical-lab capability.
 *
 * Specialized PersonRole capabilities remain the first gate; these canonical
 * permission keys provide the second gate and make organization-scoped DENY
 * overrides effective on every API route. A broad permission ALLOW cannot
 * invent a clinical job capability that the assigned role does not possess.
 */
export const MEDICAL_LAB_CAPABILITY_PERMISSIONS: Readonly<Record<MedicalLabCapability, readonly string[]>> = {
  'specimen.collect': ['lab.write'],
  'specimen.receive': ['lab.write'],
  'order.read': ['lab.read'],
  'order.process': ['lab.write'],
  'order.cancel': ['lab.write'],
  'order.assign': ['lab.write'],
  'result.write': ['lab.write'],
  'result.verify': ['lab.manage', 'medical.read'],
  'result.interpret': ['lab.manage', 'medical.read'],
  'quality.perform': ['lab.manage'],
  'finance.read': ['billing.read'],
  'finance.manage': ['billing.manage'],
  'staff.read': ['staff.read'],
  'staff.write': ['staff.write'],
  'staff.manage': ['staff.manage'],
  'intake.read': ['lab.read'],
  'intake.manage': ['lab.write'],
  'intake.configure': ['lab.write'],
};

/** Effective organization finance authority: a personal DENY always wins. */
/** Direct medical-lab sales cannot be billed after the order is cancelled. */
export function medicalLabOrderAcceptsPayment(status: string): boolean {
  return ['ordered', 'sample_collected', 'received', 'processing', 'result_ready', 'verified'].includes(
    String(status || '').trim().toLowerCase(),
  );
}

function policyAllowsMedicalLabPermission(
  policy: { permissions: readonly string[]; denied: readonly string[] },
  requiredPermission: string,
): boolean {
  return !policy.denied.includes(requiredPermission)
    && permissionsSatisfy(new Set(policy.permissions), requiredPermission);
}

export function medicalLabCanManageFinance(
  roleKeys: readonly string[],
  policy: { permissions: readonly string[]; denied: readonly string[] },
): boolean {
  return !policy.denied.includes('billing.manage')
    && (medicalLabRoleAllows(roleKeys, 'finance.manage')
      || policyAllowsMedicalLabPermission(policy, 'billing.manage'));
}

export function medicalLabRolesForWorkspace(roleKeys: readonly string[]): string[] {
  return Array.from(new Set(roleKeys.map((key) => String(key || '').trim().toLowerCase().replace(/\./g, '_'))
    .filter((key) => Object.prototype.hasOwnProperty.call(ROLE_CAPABILITIES, key)))).sort();
}

export const MEDICAL_LAB_CAPABILITIES: readonly MedicalLabCapability[] = [
  'specimen.collect',
  'specimen.receive',
  'order.read',
  'order.process',
  'order.cancel',
  'order.assign',
  'result.write',
  'result.verify',
  'result.interpret',
  'quality.perform',
  'finance.read',
  'finance.manage',
  'staff.read',
  'staff.write',
  'staff.manage',
  'intake.read',
  'intake.manage',
  'intake.configure',
];

export function medicalLabCapabilitiesForRoles(roleKeys: readonly string[]): MedicalLabCapability[] {
  return MEDICAL_LAB_CAPABILITIES.filter((capability) => medicalLabRoleAllows(roleKeys, capability));
}

/** Apply per-member financial overrides after role defaults; explicit DENY wins. */
export function medicalLabEffectiveCapabilities(
  roleKeys: readonly string[],
  policy: { permissions: readonly string[]; denied: readonly string[] },
): MedicalLabCapability[] {
  const effective = new Set<MedicalLabCapability>(medicalLabCapabilitiesForRoles(roleKeys));

  // Personal ALLOW is intentionally supported for finance, where a scoped
  // cashier/finance exception is a recognized business workflow. It does not
  // grant clinical, production, staff or intake capabilities by itself.
  if (policyAllowsMedicalLabPermission(policy, 'billing.read')) effective.add('finance.read');
  if (policyAllowsMedicalLabPermission(policy, 'billing.manage')) effective.add('finance.manage');

  // DENY is evaluated after role grants and ALLOW exceptions. Higher actions
  // satisfy lower requirements (billing.manage implies billing.read), while
  // resolveUserPermissionPolicy expands explicit DENY into blocked higher keys.
  for (const capability of MEDICAL_LAB_CAPABILITIES) {
    const requiredPermissions = MEDICAL_LAB_CAPABILITY_PERMISSIONS[capability];
    if (requiredPermissions.some((key) => !policyAllowsMedicalLabPermission(policy, key))) {
      effective.delete(capability);
    }
  }

  return MEDICAL_LAB_CAPABILITIES.filter((capability) => effective.has(capability));
}

/** Legacy fallback may be used only when exactly one laboratory membership exists. */
export function selectUniqueMedicalLabMembershipId(
  memberships: readonly { labId?: string | null }[],
): string | null {
  if (memberships.length !== 1) return null;
  const labId = String(memberships[0]?.labId || '').trim();
  return labId || null;
}


export type MedicalLabAssignmentRole = 'validator' | 'doctor';
export type MedicalLabFinanceAccessScope =
  | { kind: 'organization' }
  | { kind: 'branch'; branchId: string }
  | { kind: 'denied' };

const ORGANIZATION_FINANCE_ROLES = new Set([
  'medical_lab_owner',
  'medical_lab_admin',
  'medical_lab_finance',
]);
const BRANCH_FINANCE_ROLES = new Set([
  'medical_lab_manager',
  'medical_lab_reception',
  'medical_lab_technician',
]);

/**
 * Payout wallets are organization-owned. Branch finance roles may only read
 * receipts for their active branch and must never inherit organization-wide
 * wallet, settlement or payout visibility.
 */
export function resolveMedicalLabFinanceAccessScope(
  roleKeys: readonly string[],
  activeBranchId: string | null | undefined,
): MedicalLabFinanceAccessScope {
  const roles = medicalLabRolesForWorkspace(roleKeys);
  if (roles.some((role) => ORGANIZATION_FINANCE_ROLES.has(role))) {
    return { kind: 'organization' };
  }
  if (roles.some((role) => BRANCH_FINANCE_ROLES.has(role))) {
    const branchId = String(activeBranchId || '').trim();
    return branchId ? { kind: 'branch', branchId } : { kind: 'denied' };
  }
  return { kind: 'denied' };
}

export type MedicalLabOrderAccessScope =
  | { kind: 'organization' }
  | { kind: 'branch'; branchId: string }
  | { kind: 'assigned'; assignmentRoles: MedicalLabAssignmentRole[] }
  | { kind: 'denied' };

const ORGANIZATION_ORDER_ROLES = new Set([
  'medical_lab_owner',
  'medical_lab_admin',
  'medical_lab_quality',
]);
const BRANCH_ORDER_ROLES = new Set([
  'medical_lab_manager',
  'medical_lab_reception',
  'medical_lab_technician',
]);

export function medicalLabAssignmentRoleForWorkspaceRole(roleKey: string | null | undefined): MedicalLabAssignmentRole | null {
  const key = String(roleKey || '').trim().toLowerCase();
  if (key === 'medical_lab_validator') return 'validator';
  if (key === 'medical_lab_doctor') return 'doctor';
  return null;
}

export function medicalLabRoleKeysForAssignmentRole(role: MedicalLabAssignmentRole): string {
  return role === 'validator' ? 'medical_lab_validator' : 'medical_lab_doctor';
}

/**
 * The role registry uses ORGANIZATION / BRANCH / ASSIGNED scopes. Resolve the
 * effective order scope from the union of explicit organization-scoped roles.
 * Finance-only or unknown identities fail closed; branch roles require a live
 * branch in the active laboratory context; clinical specialists require an
 * explicit order assignment.
 */
export function resolveMedicalLabOrderAccessScope(
  roleKeys: readonly string[],
  activeBranchId: string | null | undefined,
): MedicalLabOrderAccessScope {
  const roles = medicalLabRolesForWorkspace(roleKeys);

  if (roles.some((role) => ORGANIZATION_ORDER_ROLES.has(role))) {
    return { kind: 'organization' };
  }

  if (roles.some((role) => BRANCH_ORDER_ROLES.has(role))) {
    const branchId = String(activeBranchId || '').trim();
    return branchId ? { kind: 'branch', branchId } : { kind: 'denied' };
  }

  const assignmentRoles = Array.from(new Set(
    roles.map(medicalLabAssignmentRoleForWorkspaceRole).filter((role): role is MedicalLabAssignmentRole => role !== null),
  ));
  if (assignmentRoles.length) return { kind: 'assigned', assignmentRoles };

  return { kind: 'denied' };
}

export type MedicalLabTeamAccessScope =
  | { kind: 'organization' }
  | { kind: 'branch'; branchId: string }
  | { kind: 'denied' };

const ORGANIZATION_TEAM_ROLES = new Set(['medical_lab_owner', 'medical_lab_admin']);
const BRANCH_TEAM_ROLES = new Set(['medical_lab_manager']);

/**
 * Team roster scope is deliberately narrower than order scope. Quality roles
 * may read organization-level orders but must not widen a branch manager's
 * staff directory access.
 */
export function resolveMedicalLabTeamAccessScope(
  roleKeys: readonly string[],
  activeBranchId: string | null | undefined,
): MedicalLabTeamAccessScope {
  const roles = medicalLabRolesForWorkspace(roleKeys);
  if (roles.some((role) => ORGANIZATION_TEAM_ROLES.has(role))) {
    return { kind: 'organization' };
  }
  if (roles.some((role) => BRANCH_TEAM_ROLES.has(role))) {
    const branchId = String(activeBranchId || '').trim();
    return branchId ? { kind: 'branch', branchId } : { kind: 'denied' };
  }
  return { kind: 'denied' };
}

export function isMedicalLabAssignmentRole(value: unknown): value is MedicalLabAssignmentRole {
  return value === 'validator' || value === 'doctor';
}


export type MedicalLabDirectIntakeAccessScope =
  | { kind: 'organization' }
  | { kind: 'branch'; branchId: string }
  | { kind: 'denied' };

export function resolveMedicalLabDirectIntakeScope(
  roleKeys: readonly string[],
  activeBranchId: string | null | undefined,
): MedicalLabDirectIntakeAccessScope {
  const roles = medicalLabRolesForWorkspace(roleKeys);
  if (roles.some((role) => role === 'medical_lab_owner' || role === 'medical_lab_admin')) {
    return { kind: 'organization' };
  }
  if (roles.some((role) => role === 'medical_lab_manager' || role === 'medical_lab_reception')) {
    const branchId = String(activeBranchId || '').trim();
    return branchId ? { kind: 'branch', branchId } : { kind: 'denied' };
  }
  return { kind: 'denied' };
}
