import { installContentCatalogJsonGuard } from '../../iam/contentCatalogMiddleware.js';
import type { UserRole } from '@prisma/client';
import { PARTNER_ROLE_BY_KEY } from '../../lib/roleAccessRegistry.js';
import { CLINIC_ROLE_BY_KEY } from '../../lib/clinicRoleAccessRegistry.js';

installContentCatalogJsonGuard();

/**
 * One row per workspace the user actually belongs to.
 *
 * `GET /me/contexts` used to concatenate two lists and return both: the legacy
 * membership tables and the unified Person → Organization graph. The merge
 * below keeps one workspace identity while preserving both legacy and unified
 * ids for compatibility.
 */

export type ScopeType =
  | 'CLINIC'
  | 'DIAGNOSTIC_CENTER'
  | 'LABORATORY'
  | 'SUPPLIER'
  | 'LECTURER'
  | 'ACADEMY'
  | 'PARTNER'
  | 'EMPLOYER';

/**
 * A workspace branch hint is useful only when at least one active partner role
 * is organization- or branch-scoped. ASSIGNED/OWN roles select individual work
 * items and must not inherit an arbitrary default branch from the organization.
 */
type PartnerBranchHintMode = 'DEFAULT' | 'MEMBERSHIP' | 'NONE';

function partnerBranchHintMode(roleKey: string): PartnerBranchHintMode {
  const aliases: Record<string, string> = {
    DIAGNOSTIC_RADIOLOGIST: 'RADIOLOGIST',
  };
  const roleKeys = String(roleKey || '').split(',').map((key) => key.trim().toUpperCase()).filter(Boolean);
  const scopes = roleKeys
    .map((key) => PARTNER_ROLE_BY_KEY[aliases[key] || key]?.defaultScope ?? CLINIC_ROLE_BY_KEY[aliases[key] || key]?.defaultScope)
    .filter((scope): scope is 'ORGANIZATION' | 'BRANCH' | 'ASSIGNED' | 'OWN' => Boolean(scope));
  // Existing clinic and non-partner role keys have no entry in the partner
  // registry; preserve their organization default-branch hint behavior.
  if (scopes.length === 0 || scopes.includes('ORGANIZATION')) return 'DEFAULT';
  if (scopes.includes('BRANCH')) return 'MEMBERSHIP';
  return 'NONE';
}

export function shouldAttachDefaultPartnerBranchHint(roleKey: string): boolean {
  return partnerBranchHintMode(roleKey) === 'DEFAULT';
}

export function shouldAttachMemberPartnerBranchHint(roleKey: string): boolean {
  return partnerBranchHintMode(roleKey) === 'MEMBERSHIP';
}

export interface WorkspaceContext {
  id: string;
  scopeType: ScopeType;
  scopeId: string;
  organizationId?: string;
  branchId?: string;
  branchName?: string;
  branchCode?: string;
  branchSelectionRequired?: boolean;
  name: string;
  roleKey: string;
  roleLabel: string;
  personType?: string;
  logo?: string | null;
  joinedAt?: Date;
  role?: string;
  clinic?: unknown;
  supplier?: unknown;
  academy?: unknown;
  level?: string;
}

export interface WorkspaceBranchHint {
  organizationId: string;
  branchId: string;
  branchName: string;
  branchCode?: string | null;
  isDefault: boolean;
}

/**
 * Attach display-only branch labels without widening the active data scope.
 * The authenticated branch wins for the active organization; other
 * organization-level workspaces receive only their active default.
 * Branch-scoped partner roles never inherit an arbitrary default branch.
 */
export function attachWorkspaceBranchHints(
  contexts: WorkspaceContext[],
  branches: readonly WorkspaceBranchHint[],
  activeContext: { organizationId?: string | null; branchId?: string | null } = {},
): WorkspaceContext[] {
  const branchById = new Map(branches.map((branch) => [branch.branchId, branch]));
  const defaultByOrganization = new Map<string, WorkspaceBranchHint>();
  for (const branch of branches) {
    if (branch.isDefault && !defaultByOrganization.has(branch.organizationId)) {
      defaultByOrganization.set(branch.organizationId, branch);
    }
  }

  const activeOrganizationId = String(activeContext.organizationId || '').trim();
  const activeBranchId = String(activeContext.branchId || '').trim();

  return contexts.map((context) => {
    const next = { ...context };
    const isActiveOrganization = Boolean(
      activeOrganizationId && activeBranchId && context.organizationId === activeOrganizationId,
    );
    const activeBranch = isActiveOrganization ? branchById.get(activeBranchId) : undefined;
    const activeBranchMatchesOrganization = activeBranch?.organizationId === context.organizationId;

    if (shouldAttachMemberPartnerBranchHint(context.roleKey)) {
      if (activeBranchMatchesOrganization) {
        next.branchId = activeBranchId;
        delete next.branchSelectionRequired;
      }
    } else if (!shouldAttachDefaultPartnerBranchHint(context.roleKey)) {
      delete next.branchId;
    } else if (isActiveOrganization) {
      next.branchId = activeBranchId;
    } else if (!next.branchId && context.organizationId) {
      const defaultBranch = defaultByOrganization.get(context.organizationId);
      if (defaultBranch) next.branchId = defaultBranch.branchId;
    }

    const selectedBranch = next.branchId ? branchById.get(next.branchId) : undefined;
    if (selectedBranch && selectedBranch.organizationId === next.organizationId) {
      next.branchName = selectedBranch.branchName;
      next.branchCode = selectedBranch.branchCode ?? undefined;
    } else {
      delete next.branchName;
      delete next.branchCode;
    }
    return next;
  });
}

const ORG_TYPE_TO_SCOPE: Record<string, ScopeType> = {
  CLINIC: 'CLINIC',
  DIAGNOSTIC_CENTER: 'DIAGNOSTIC_CENTER',
  LABORATORY: 'LABORATORY',
  SUPPLIER_COMPANY: 'SUPPLIER',
  SUPPLIER: 'SUPPLIER',
  ACADEMY: 'ACADEMY',
  PARTNER: 'PARTNER',
  EMPLOYER: 'EMPLOYER',
};

const PERSON_TYPE_TO_SCOPE: Record<string, ScopeType> = {
  LECTURER: 'LECTURER',
  SUPPLIER_REP: 'SUPPLIER',
};

const ROLE_LABELS: Record<string, string> = {
  owner: 'Владелец',
  director: 'Руководитель',
  admin: 'Администратор',
  manager: 'Управляющий',
  doctor: 'Врач',
  assistant: 'Ассистент',
  radiologist: 'Рентгенолог',
  radiology_technician: 'Рентген-лаборант',
  operator: 'Оператор',
  reception: 'Регистратура',
  receptionist: 'Регистратор',
  accountant: 'Бухгалтер',
  cashier: 'Кассир',
  nurse: 'Ассистент / медсестра',
  intern: 'Стажёр',
  lab: 'Лаборант',
  laboratory: 'Лаборатория',
  laboratory_owner: 'Владелец лаборатории',
  laboratory_admin: 'Администратор лаборатории',
  laboratory_manager: 'Управляющий лаборатории',
  laboratory_technician: 'Лаборант',
  lab_diagnostic: 'Диагностическая лаборатория',
  developer: 'Разработчик',
  patient: 'Пациент',
  org_owner: 'Владелец',
  org_admin: 'Администратор',
  supplier_rep: 'Представитель поставщика',
  platform_admin: 'Платформа',
  diagnostic_owner: 'Владелец диагностического центра',
  diagnostic_admin: 'Администратор диагностического центра',
  diagnostic_manager: 'Управляющий диагностического центра',
  diagnostic_operator: 'Оператор диагностического центра',
  diagnostic_radiologist: 'Рентгенолог диагностического центра',
  diagnostic_reception: 'Регистратура диагностического центра',
  diagnostic_finance: 'Финансы диагностического центра',
  diagnostic_quality: 'Контроль качества диагностики',
  medical_lab_owner: 'Владелец медицинской лаборатории',
  medical_lab_admin: 'Администратор медицинской лаборатории',
  medical_lab_manager: 'Управляющий медицинской лаборатории',
  medical_lab_reception: 'Регистратура медицинской лаборатории',
  medical_lab_technician: 'Лаборант',
  medical_lab_validator: 'Валидатор результатов',
  medical_lab_doctor: 'Врач лаборатории',
  medical_lab_finance: 'Финансы медицинской лаборатории',
  medical_lab_quality: 'Контроль качества лаборатории',
  dental_lab_owner: 'Владелец зуботехнической лаборатории',
  dental_lab_admin: 'Администратор зуботехнической лаборатории',
  dental_lab_manager: 'Управляющий зуботехнической лаборатории',
  lab_coordinator: 'Координатор лаборатории',
  dental_technician: 'Зубной техник',
  cad_designer: 'CAD-дизайнер',
  ceramist: 'Керамист',
  orthodontic_technician: 'Ортодонтический техник',
  qc_specialist: 'Контроль качества лаборатории',
  lab_finance: 'Финансы лаборатории',
  seller: 'Продавец',
  supplier: 'Поставщик',
  lecturer: 'Лектор',
  academy_owner: 'Владелец академии',
  student: 'Студент',
  support: 'Поддержка',
  superadmin: 'Платформа',
  member: 'Участник',
  employer_owner: 'Владелец работодателя',
  employer_recruiter: 'Рекрутер',
  employer_viewer: 'Наблюдатель работодателя',
};

export function roleLabelFor(roleKey: string | null | undefined): string {
  if (!roleKey) return ROLE_LABELS.member;
  const first = String(roleKey).split(',')[0].trim();
  const last = first.includes('.') ? first.slice(first.lastIndexOf('.') + 1) : first;
  return ROLE_LABELS[last.toLowerCase()] || ROLE_LABELS.member;
}

const PARTNER_ROLE_TO_USER_ROLE: Record<string, UserRole> = {
  owner: 'OWNER', org_owner: 'OWNER', diagnostic_owner: 'OWNER', medical_lab_owner: 'OWNER', dental_lab_owner: 'OWNER',
  admin: 'ADMIN', org_admin: 'ADMIN', diagnostic_admin: 'ADMIN', medical_lab_admin: 'ADMIN', dental_lab_admin: 'ADMIN',
  manager: 'MANAGER', diagnostic_manager: 'MANAGER', medical_lab_manager: 'MANAGER', dental_lab_manager: 'MANAGER',
  radiologist: 'DOCTOR', diagnostic_radiologist: 'DOCTOR', doctor: 'DOCTOR', medical_lab_doctor: 'DOCTOR', validator: 'DOCTOR', medical_lab_validator: 'DOCTOR',
  operator: 'ASSISTANT', diagnostic_operator: 'ASSISTANT', reception: 'ASSISTANT', diagnostic_reception: 'ASSISTANT', medical_lab_reception: 'ASSISTANT', lab_coordinator: 'ASSISTANT',
  technician: 'LAB', dental_technician: 'LAB', dental_lab_technician: 'LAB', medical_lab_technician: 'LAB', cad_designer: 'LAB', ceramist: 'LAB', orthodontic_technician: 'LAB',
  finance: 'ADMIN', diagnostic_finance: 'ADMIN', medical_lab_finance: 'ADMIN', lab_finance: 'ADMIN',
  quality: 'ADMIN', diagnostic_quality: 'ADMIN', medical_lab_quality: 'ADMIN', qc_specialist: 'ADMIN',
  cashier: 'CASHIER', seller: 'ASSISTANT', supplier_rep: 'ASSISTANT', supplier: 'ASSISTANT', support: 'SUPPORT',
  student: 'STUDENT', lecturer: 'STUDENT', academy_owner: 'STUDENT', member: 'PATIENT',
  employer_owner: 'OWNER', employer_recruiter: 'MANAGER', employer_viewer: 'ASSISTANT',
};

export function userRoleForPartnerRole(roleKey: string | null | undefined, fallback: UserRole): UserRole {
  const key = String(roleKey || '').trim().toLowerCase();
  return PARTNER_ROLE_TO_USER_ROLE[key] || fallback;
}

export interface LegacyClinicRow {
  id: string;
  role: string;
  clinicId: string;
  joinedAt?: Date;
  clinic?: { id: string; name: string; logo?: string | null } | null;
}

export interface LegacySupplierRow {
  id: string;
  role: string;
  supplierId: string;
  createdAt?: Date;
  supplier?: { id: string; name: string } | null;
}

export interface LegacyLecturerRow {
  id: string;
  level?: string | null;
  academy?: { id: string; name: string } | null;
}

export interface LegacyDiagnosticCenterRow {
  id: string;
  role: string;
  centerId: string;
  createdAt?: Date;
  center?: { id: string; name: string; logo?: string | null } | null;
}

export interface LegacyLaboratoryRow {
  id: string;
  role: string;
  labId: string;
  createdAt?: Date;
  lab?: { id: string; name: string } | null;
}

export interface UnifiedPersonRow {
  id: string;
  personType: string;
  originalId?: string | null;
  organization?: {
    id: string;
    name: string;
    type: string;
    logo?: string | null;
    originalId?: string | null;
  } | null;
  personRoles?: Array<{
    scopeType: string;
    scopeId: string | null;
    role: { key: string };
  }>;
  branchMemberships?: Array<{
    branchId: string;
    branch?: { organizationId?: string | null; active?: boolean };
  }>;
}

export interface ContextSources {
  memberships: LegacyClinicRow[];
  supplierMemberships: LegacySupplierRow[];
  lecturer: LegacyLecturerRow | null;
  diagnosticCenterMemberships: LegacyDiagnosticCenterRow[];
  laboratoryMemberships: LegacyLaboratoryRow[];
  persons: UnifiedPersonRow[];
}

export function buildWorkspaceContexts(sources: ContextSources): WorkspaceContext[] {
  const byIdentity = new Map<string, WorkspaceContext>();
  const canonicalIds = new Set<string>();

  // Canonical Person → Organization → PersonRole is authoritative. Legacy
  // membership rows remain compatibility inputs only when no canonical
  // workspace exists for the same scope. This prevents a stale ClinicMember /
  // partner membership from leaking a second or incorrectly scoped workspace.
  const putCanonical = (entry: WorkspaceContext) => {
    canonicalIds.add(entry.id);
    byIdentity.set(entry.id, entry);
  };

  const putLegacy = (entry: WorkspaceContext) => {
    if (canonicalIds.has(entry.id)) return;
    byIdentity.set(entry.id, entry);
  };

  // SupplierMember stores an additional operational role (owner/manager/seller)
  // that is not represented by the generic canonical "seller" permission role.
  // Keep it alongside the canonical role so the frontend can render owner-only
  // team management and owner/manager finance navigation without changing API
  // authorization, which continues to use the verified SupplierMember row.
  const supplierRoleByEntityId = new Map(
    sources.supplierMemberships.map((membership) => {
      const role = String(membership.role || 'seller').trim().toLowerCase();
      // "seller" already exists as the canonical PersonRole. Preserve it once;
      // owner/manager are additional operational roles needed by the workspace.
      return [membership.supplierId, role === 'seller' ? 'seller' : `supplier.${role}`];
    }),
  );

  // Canonical PersonRole is the source of truth for partner role identity.
  // Legacy membership rows intentionally store coarse operational roles, so
  // using them directly can lose the scoped application role.
  const canonicalPartnerRoles = new Map<string, string>();
  for (const p of sources.persons) {
    const org = p.organization;
    if (!org) continue;
    const scopeType = PERSON_TYPE_TO_SCOPE[p.personType] || ORG_TYPE_TO_SCOPE[org.type];
    if (!scopeType || !org.originalId) continue;
    const roleKey = (p.personRoles || []).find((pr) =>
      pr.scopeType === 'organization' &&
      pr.scopeId === org.id &&
      /^(seller|supplier|supplier_rep|diagnostic_|medical_lab_|dental_lab_|employer_|lab_coordinator|dental_technician|cad_designer|ceramist|orthodontic_technician|qc_specialist|lab_finance)/i.test(pr.role.key),
    )?.role.key;
    if (roleKey) {
      // Keep both canonical Organization.id and mirrored source id aliases.
      // Legacy workspace memberships use the source entity id, while unified
      // Person rows are keyed by Organization.id during context merging.
      canonicalPartnerRoles.set(scopeType + ':' + org.id, roleKey);
      if (org.originalId) canonicalPartnerRoles.set(scopeType + ':' + org.originalId, roleKey);
    }
  }
  for (const m of sources.memberships) {
    putLegacy({
      id: `CLINIC:${m.clinicId}`,
      scopeType: 'CLINIC',
      scopeId: m.clinicId,
      name: m.clinic?.name || 'Клиника',
      roleKey: `clinic.${String(m.role).toLowerCase()}`,
      roleLabel: roleLabelFor(m.role),
      logo: m.clinic?.logo ?? null,
      joinedAt: m.joinedAt,
      role: m.role,
      clinic: m.clinic ?? undefined,
    });
  }

  for (const m of sources.supplierMemberships) {
    putLegacy({
      id: `SUPPLIER:${m.supplierId}`,
      scopeType: 'SUPPLIER',
      scopeId: m.supplierId,
      name: m.supplier?.name || 'Поставщик',
      roleKey: `supplier.${m.role}`,
      roleLabel: roleLabelFor(m.role),
      joinedAt: m.createdAt,
      role: m.role,
      supplier: m.supplier ?? undefined,
    });
  }

  for (const m of sources.diagnosticCenterMemberships) {
    putLegacy({
      id: 'DIAGNOSTIC_CENTER:' + m.centerId,
      scopeType: 'DIAGNOSTIC_CENTER',
      scopeId: m.centerId,
      name: m.center?.name || 'Диагностический центр',
      roleKey: canonicalPartnerRoles.get('DIAGNOSTIC_CENTER:' + m.centerId) || `diagnostic_${String(m.role).toLowerCase()}`,
      roleLabel: roleLabelFor(m.role),
      joinedAt: m.createdAt,
      role: m.role,
    });
  }

  for (const m of sources.laboratoryMemberships) {
    putLegacy({
      id: 'LABORATORY:' + m.labId,
      scopeType: 'LABORATORY',
      scopeId: m.labId,
      name: m.lab?.name || 'Лаборатория',
      roleKey: (canonicalPartnerRoles.get('LABORATORY:' + m.labId) || (() => {
        const legacyRole = String(m.role).toLowerCase();
        if (legacyRole === 'technician') return 'laboratory_technician,medical_lab_technician,dental_technician';
        return `laboratory_${legacyRole}`;
      })()),
      roleLabel: roleLabelFor(m.role),
      joinedAt: m.createdAt,
      role: m.role,
    });
  }

  if (sources.lecturer?.academy) {
    const l = sources.lecturer;
    putLegacy({
      id: `LECTURER:${l.id}`,
      scopeType: 'LECTURER',
      scopeId: l.id,
      name: l.academy?.name || 'Академия',
      roleKey: 'lecturer',
      roleLabel: roleLabelFor('lecturer'),
      role: l.level ?? undefined,
      level: l.level ?? undefined,
      academy: l.academy ?? undefined,
    });
  }

  for (const p of sources.persons) {
    const org = p.organization;
    if (!org) continue;

    const scopeType = PERSON_TYPE_TO_SCOPE[p.personType] || ORG_TYPE_TO_SCOPE[org.type];
    if (!scopeType) continue;

    const entityId =
      scopeType === 'LECTURER'
        ? p.originalId || org.originalId || org.id
        : org.originalId || org.id;

    const canonicalRoleKeys = (p.personRoles || [])
      .filter((pr) => pr.scopeType === 'organization' && pr.scopeId === org.id)
      .map((pr) => pr.role.key);
    const supplierMembershipRole = scopeType === 'SUPPLIER' ? supplierRoleByEntityId.get(entityId) : undefined;
    const roleKey = Array.from(new Set([
      supplierMembershipRole,
      ...canonicalRoleKeys,
    ].filter((key): key is string => Boolean(key)))).join(',') || p.personType.toLowerCase();

    const activeMemberBranchIds = shouldAttachMemberPartnerBranchHint(roleKey)
      ? Array.from(new Set((p.branchMemberships || [])
          .filter((membership) =>
            membership.branch?.active !== false &&
            membership.branch?.organizationId === org.id,
          )
          .map((membership) => membership.branchId)))
      : [];
    // A single assignment is an unambiguous default. Multiple or zero
    // assignments require an explicit user choice before entering the workspace.
    const memberBranchId = activeMemberBranchIds.length === 1 ? activeMemberBranchIds[0] : undefined;
    const branchSelectionRequired = shouldAttachMemberPartnerBranchHint(roleKey)
      && activeMemberBranchIds.length !== 1;

    putCanonical({
      id: `${scopeType}:${entityId}`,
      scopeType,
      scopeId: entityId,
      organizationId: org.id,
      ...(memberBranchId ? { branchId: memberBranchId } : {}),
      ...(branchSelectionRequired ? { branchSelectionRequired: true } : {}),
      name: org.name,
      roleKey,
      roleLabel: roleLabelFor(roleKey),
      role: roleKey,
      personType: p.personType,
      logo: org.logo ?? null,
    });
  }

  return Array.from(byIdentity.values());
}
