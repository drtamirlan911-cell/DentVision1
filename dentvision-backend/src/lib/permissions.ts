/**
 * Unified IAM permission model — single source of truth for all access control.
 *
 * Architecture (GitHub/Notion-style RBAC):
 *   Module × Action  →  PermissionKey (e.g. "patients.read")
 *   Role  →  Module:Action[]  →  resolved PermissionKey[]
 *
 * One matrix governs both backend middleware AND frontend page visibility.
 * SUPERADMIN is a wildcard — handled in roleHasPermission().
 */

// ─── Modules ───
type Module =
  | 'patients' | 'appointments' | 'medical' | 'billing' | 'inventory'
  | 'lab' | 'staff' | 'settings' | 'analytics' | 'diagnostics'
  | 'academy' | 'shop' | 'community' | 'audit' | 'admin' | 'bi'
  | 'profile' | 'backup' | 'security' | 'dashboard' | 'platform' | 'jobs';

// ─── Actions ───
type Action = 'read' | 'write' | 'delete' | 'manage';
// manage = full admin (settings, billing actions, staff management)

// ─── Role → Module permissions ───
type RoleMatrixRow = Partial<Record<Module, Action[]>> & { '*'?: ['*'] };

const PLATFORM_PRIVILEGED_ROLES = new Set(['SUPERADMIN', 'PLATFORM_OWNER']);
export function isPlatformPrivilegedRole(role: string | null | undefined): boolean {
  return PLATFORM_PRIVILEGED_ROLES.has(String(role || '').toUpperCase());
}

const MATRIX: Record<string, RoleMatrixRow> = {
  SUPERADMIN: { '*': ['*'] },
  // Platform ownership is governance, not clinical authority. It can govern
  // accounts, tenants, financial oversight, audits and platform operations;
  // patient/medical/appointment/clinic-finance permissions are intentionally absent.
  PLATFORM_OWNER: {
    admin: ['read', 'manage'],
    platform: ['read', 'manage'],
    audit: ['read'],
    security: ['read', 'manage'],
  },

  OWNER: {
    patients:     ['read', 'write', 'delete'],
    appointments: ['read', 'write', 'delete'],
    // `medical.manage` is the clinical sign-off right: approving a treatment
    // plan and publishing it to the patient. Held by OWNER and DOCTOR only —
    // deliberately NOT by ADMIN, who can author and edit a plan but must not
    // be the one who certifies it clinically. That separation is the whole
    // point of the approval layer (modules/patient-presentation).
    medical:      ['read', 'write', 'delete', 'manage'],
    billing:      ['read', 'write', 'delete', 'manage'],
    inventory:    ['read', 'write', 'delete'],
    lab:          ['read', 'write', 'delete'],
    staff:        ['read', 'write', 'delete', 'manage'],
    settings:     ['manage'],
    analytics:    ['read'],
    diagnostics:  ['read', 'write'],
    // Academy registry mutations and lecturer verification are platform-wide
    // governance operations guarded by academy.manage. Academy owners and
    // invited lecturers use their separate organization-scoped workflows;
    // their membership roles must never carry academy.manage. SUPERADMIN keeps
    // the global governance capability; academy.read remains available for
    // marketplace browsing and learning content.
    academy:      ['read'],
    shop:         ['manage'],
    community:    ['read', 'write'],
    audit:        ['read'],
    bi:           ['read'],
    backup:       ['read'],
    dashboard:    ['read'],
    jobs:         ['read', 'write', 'manage'],
  },

  ADMIN: {
    patients:     ['read', 'write', 'delete'],
    appointments: ['read', 'write', 'delete'],
    medical:      ['read', 'write'],
    billing:      ['read', 'write', 'manage'],
    inventory:    ['read', 'write'],
    lab:          ['read', 'write'],
    staff:        ['read', 'write'],
    settings:     ['manage'],
    analytics:    ['read'],
    diagnostics:  ['read', 'write'],
    // See OWNER above — same platform-scope reasoning applies to ADMIN.
    academy:      ['read'],
    shop:         ['manage'],
    community:    ['read', 'write'],
    jobs:         ['read', 'write'],
  },

  MANAGER: {
    patients:     ['read'],
    appointments: ['read'],
    billing:      ['read'],
    inventory:    ['read', 'write'],
    lab:          ['read'],
    staff:        ['read'],
    analytics:    ['read'],
    diagnostics:  ['read'],
    shop:         ['read'],
    academy:      ['read'],
    dashboard:    ['read'],
    jobs:         ['read', 'write'],
  },

  DOCTOR: {
    patients:     ['read', 'write'],
    appointments: ['read', 'write'],
    medical:      ['read', 'write', 'manage'],
    billing:      ['read'],
    lab:          ['read', 'write'],
    diagnostics:  ['read'],
    shop:         ['read'],
    academy:      ['read'],
    community:    ['read'],
  },

  ASSISTANT: {
    patients:     ['read'],
    appointments: ['read', 'write'],
    medical:      ['read'],
    inventory:    ['read'],
    lab:          ['read'],
    shop:         ['read'],
    academy:      ['read'],
    community:    ['read'],
    diagnostics:  ['read'],
  },

  LAB: {
    // Clinic LAB receives patient context through authorized referrals, not the clinic-wide patient or inventory registers.
    lab:          ['read', 'write'],
    shop:         ['read'],
    diagnostics:  ['read'],
  },

  // Cashier handles invoices and payments in the active clinic branch. This is
  // deliberately separate from ADMIN and grants no clinical notes or inventory.
  CASHIER: {
    patients:     ['read'],
    appointments: ['read'],
    billing:      ['read', 'write', 'manage'],
    shop:         ['read'],
  },

  // External learner, not clinic staff. Previously granted read access to
  // patients/appointments/medical — the same clinic-data exposure the legacy
  // frontend role config (auth.store.ts ORG_ROLES) independently leaked via a
  // missing fallback case. Narrowed to match: a STUDENT has no clinical
  // reason to read patient records at all.
  STUDENT: {
    shop:         ['read'],
    academy:      ['read'],
  },

  PATIENT: {
    profile:      ['read', 'write'],
    shop:         ['read'],
    academy:      ['read'],
  },

  // Platform support operates through the ticket API only. It receives no
  // clinic, patient, billing, BI, marketplace, or analytics permissions.
  // Ticket access is enforced separately by the support module policy.
  SUPPORT: {},
};

// ─── Generate PermissionKey[] from the matrix ───

export type PermissionKey = `${Module}.${Action}` | '*';

function buildPermissionKeys(row: RoleMatrixRow): PermissionKey[] {
  if (row['*']) return ['*'];
  const keys: PermissionKey[] = [];
  for (const [mod, actions] of Object.entries(row)) {
    for (const action of actions as Action[]) {
      keys.push(`${mod}.${action}` as PermissionKey);
    }
  }
  return keys;
}

export const ROLE_PERMISSIONS: Record<string, PermissionKey[]> = {};
for (const [role, row] of Object.entries(MATRIX)) {
  if (role === 'SUPERADMIN') continue; // wildcard is handled by roleHasPermission; PLATFORM_OWNER is compiled normally
  ROLE_PERMISSIONS[role] = buildPermissionKeys(row);
}

// DIRECTOR alias (not a UserRole enum value, used by frontend / jarvisBriefing etc.)
ROLE_PERMISSIONS['DIRECTOR'] = ROLE_PERMISSIONS['OWNER'];

/** Legacy compatibility — string keys for direct lookups (used in requirePermission middleware). */
export const PERMISSIONS = {
  PATIENT_READ: 'patients.read',
  PATIENT_WRITE: 'patients.write',
  PATIENT_DELETE: 'patients.delete',
  APPOINTMENT_READ: 'appointments.read',
  APPOINTMENT_WRITE: 'appointments.write',
  APPOINTMENT_DELETE: 'appointments.delete',
  INVENTORY_READ: 'inventory.read',
  INVENTORY_WRITE: 'inventory.write',
  INVENTORY_DELETE: 'inventory.delete',
  ACADEMY_MANAGE: 'academy.manage',
  SUPPLIER_MANAGE: 'shop.manage',
  COMPLIANCE_MANAGE: 'audit.read',
  PLATFORM_ANALYTICS: 'admin.read',
  FINANCE_MANAGE: 'billing.manage',
  PARTNER_MANAGE: 'shop.manage',
  WORKFLOW_MANAGE: 'settings.manage',
  BI_CLINIC: 'bi.read',
  BI_NETWORK: 'admin.read',
  BI_PLATFORM: 'admin.read',
  BI_FINANCE: 'billing.manage',
  BACKUP_READ: 'backup.read',
  JOBS_READ: 'jobs.read',
  JOBS_WRITE: 'jobs.write',
  JOBS_MANAGE: 'jobs.manage',
  SHOP_WRITE: 'shop.write',
  SUPPLIER_ORDERS_READ: 'orders.read',
  SUPPLIER_ORDERS_MANAGE: 'orders.manage',
} as const;

/**
 * Action ladder used when matching a required permission against a granted set.
 *
 * The matrix does not imply lower actions from higher ones — OWNER holds
 * `shop.manage` but not `shop.read` — so an exact-key check denies owners their
 * own data. `requirePermission` keeps exact matching; callers that gate a whole
 * capability (the AI tool surface, the AI intent router) use this instead.
 */
const ACTION_SATISFIED_BY: Record<string, string[]> = {
  read: ['read', 'write', 'delete', 'manage'],
  write: ['write', 'delete', 'manage'],
  delete: ['delete', 'manage'],
  manage: ['manage'],
};

/** Permission keys removed by an explicit DENY, including higher actions that imply the denied action. */
export function permissionKeysBlockedBy(permissionKey: string): string[] {
  const [domain, action, extra] = permissionKey.split('.');
  if (!domain || !action || extra) return [permissionKey];
  return (ACTION_SATISFIED_BY[action] || [action]).map((candidate) => `${domain}.${candidate}`);
}

/** Does a resolved permission set satisfy a required key? */
export function permissionsSatisfy(granted: Set<string>, required: string): boolean {
  if (granted.has('*')) return true;
  if (granted.has(required)) return true;

  const [mod, action] = required.split('.');
  if (!mod || !action) return false;

  return (ACTION_SATISFIED_BY[action] || [action]).some((a) => granted.has(`${mod}.${a}`));
}

export function roleHasPermission(role: string | undefined | null, key: PermissionKey | string): boolean {
  if (!role) return false;
  if (String(role).toUpperCase() === 'SUPERADMIN') return true;
  // Map legacy singular keys (patient.read → patients.read) to new plural form.
  const resolved = (LEGACY_KEY_MAP as Record<string, string>)[key] || key;
  if (resolved.startsWith('admin.') && !isPlatformPrivilegedRole(role)) return false;
  return (ROLE_PERMISSIONS[role] || []).includes(resolved as PermissionKey);
}

/** Legacy key → new key (backward compat for routes still using old names). */
export const LEGACY_KEY_MAP: Record<string, string> = {
  'patient.read': 'patients.read',
  'patient.write': 'patients.write',
  'patient.delete': 'patients.delete',
  'appointment.read': 'appointments.read',
  'appointment.write': 'appointments.write',
  'appointment.delete': 'appointments.delete',
  'finance.manage': 'billing.manage',
  'finance.read': 'billing.read',
  'bi.clinic': 'bi.read',
  'bi.network': 'admin.read',
  'bi.platform': 'admin.read',
  'bi.finance': 'billing.manage',
  'platform.analytics': 'admin.read',
  'compliance.manage': 'audit.read',
  'partner.manage': 'shop.manage',
  'supplier.manage': 'shop.manage',
  'workflow.manage': 'settings.manage',
};

/** Return ALL permissions granted to a role (wildcard for SUPERADMIN). */
export function permissionsForRole(role: string | null | undefined): PermissionKey[] {
  if (!role) return [];
  if (String(role).toUpperCase() === 'SUPERADMIN') return ['*'];
  return ROLE_PERMISSIONS[String(role).toUpperCase()] || ROLE_PERMISSIONS[role] || [];
}

// ─── Module → canonical CRM page IDs (used by frontend sidebar/navigation) ───

/**
 * Pages every authenticated caller gets, whatever their role.
 *
 * Not a role at all — this is what being logged in means: the marketplace and
 * academy catalogues, the public diagnostics directory, and one's own profile
 * and settings. Suppliers, lecturers and buyers hold no clinic role and so
 * received an empty page list, which the frontend read as "deny everything";
 * `PLATFORM_ROLES.user` in the legacy config is exactly this set.
 */
export const BASE_PAGES: readonly string[] = [
  'shop', 'school', 'profile', 'settings', 'help', 'notifications',
  'diagnostics', 'diagnostics-centers', 'diagnostics-labs', 'diagnostics-laboratories',
];

export const MODULE_PAGES: Record<string, string[]> = {
  patients:     ['patients', 'medical-card', 'visits', 'dental-chart', 'documents', 'treatment-plans', 'icd10'],
  appointments: ['schedule', 'reminders'],
  billing:      ['finance', 'cashier', 'billing', 'pricelist'],
  inventory:    ['inventory'],
  lab:          ['lab'],
  staff:        ['staff'],
  settings:     ['clinic-settings'],
  analytics:    ['analytics'],
  // `diagnostics-labs` and `diagnostics-laboratories` are the same page under
  // two ids — both appear in the frontend route table, so both must resolve.
  diagnostics:  ['diagnostics', 'diagnostics-referrals', 'diagnostics-centers', 'diagnostics-laboratories', 'diagnostics-labs', 'diagnostics-results', 'diagnostics-calendar', 'diagnostics-statistics', 'diagnostics-settings'],
  academy:      ['school'],
  shop:         ['shop', 'promotions'],
  community:    ['community'],
  jobs:         ['jobs', 'employer'],
  audit:        ['audit'],
  admin:        ['admin'],
  bi:           ['bi'],
  profile:      ['profile'],
  backup:       ['backup'],
  security:     ['security'],
  dashboard:    ['dashboard'],
  // Platform console screens. Nothing grants `platform.*` except the SUPERADMIN
  // wildcard, which is the whole point.
  platform:     ['quality', 'platform-finance', 'ai-governance', 'support', 'supplier'],
};

/**
 * Derive visible CRM pages from an effective permission set.
 *
 * Takes the resolved permissions rather than a role name so the DB permission
 * graph drives page visibility too — a role whose PersonRole grants more (or
 * less) than the matrix gets pages that match what it can actually do.
 */
export function pagesForPermissions(permissions: readonly string[]): string[] {
  const pages = new Set<string>();
  for (const perm of permissions) {
    if (perm === '*') {
      for (const p of Object.values(MODULE_PAGES)) p.forEach((id) => pages.add(id));
      return Array.from(pages);
    }
    const [mod, action] = perm.split('.');
    const modPages = MODULE_PAGES[mod];
    if (!modPages) continue;

    // Read-only billing permits scoped invoice/charge visibility, not the clinic-wide
    // Cashier/Finance workspace, which includes collection and administrative actions.
    // Catalogue visibility is not campaign administration. Only elevated
    // shop permissions expose the promotions-management page.
    if (mod === 'shop') {
      const action = perm.split('.')[1];
      pages.add('shop');
      if (action === 'write' || action === 'delete' || action === 'manage') pages.add('promotions');
      continue;
    }
    if (mod === 'billing') {
      // Billing writes are embedded workflow capabilities (for example,
      // recording a payment against a visit); they are not navigation grants.
      // Only billing.manage opens the clinic-wide Finance, Cashier and SaaS
      // subscription workspaces. Read access may expose the price list.
      if (action === 'read') {
        pages.add('pricelist');
      } else if (action === 'manage') {
        modPages.forEach((p) => pages.add(p));
      }
      continue;
    }

    modPages.forEach((p) => pages.add(p));
  }
  // The profile page is open to every authenticated user (it was in every
  // legacy role's pages list) even though no profile.* permission exists.
  if (permissions.length > 0) pages.add('profile');
  return Array.from(pages);
}

/**
 * Resolve the caller's visible page surface from their active role and effective permissions.
 *
 * Low-level read permissions can support embedded lookups and APIs without
 * granting an entire operational workspace. Platform roles also stay outside
 * clinic CRM pages; page visibility is not a wildcard expansion of API grants.
 */
const PARTNER_ROLE_PAGES: Record<string, string[]> = {
  DIAGNOSTIC: ['diagnostics', 'diagnostics-referrals', 'diagnostics-centers', 'diagnostics-results', 'diagnostics-calendar', 'diagnostics-statistics', 'diagnostics-settings', 'profile'],
  MEDICAL_LAB: ['diagnostics', 'diagnostics-referrals', 'diagnostics-laboratories', 'diagnostics-results', 'diagnostics-calendar', 'diagnostics-statistics', 'diagnostics-settings', 'profile'],
  DENTAL_LAB: ['diagnostics', 'diagnostics-referrals', 'diagnostics-laboratories', 'diagnostics-results', 'diagnostics-settings', 'profile'],
  SUPPLIER: ['supplier', 'shop', 'inventory', 'profile'],
  ACADEMY: ['school', 'profile'],
};

function partnerPageFamily(role: string): string | undefined {
  const r = String(role || '').toUpperCase();
  if (r.startsWith('DIAGNOSTIC_') || r === 'RADIOLOGIST' || r === 'RADIOLOGY_TECHNICIAN') return 'DIAGNOSTIC';
  if (r.startsWith('MEDICAL_LAB_')) return 'MEDICAL_LAB';
  if (r.startsWith('DENTAL_LAB_') || ['LAB_COORDINATOR', 'DENTAL_TECHNICIAN', 'CAD_DESIGNER', 'CERAMIST', 'ORTHODONTIC_TECHNICIAN', 'QC_SPECIALIST', 'LAB_FINANCE'].includes(r)) return 'DENTAL_LAB';
  if (r === 'SELLER') return 'SUPPLIER';
  if (r === 'LECTURER') return 'ACADEMY';
  return undefined;
}

const AI_APPROVAL_ROLES = new Set(['OWNER', 'DIRECTOR', 'ADMIN', 'DOCTOR', 'SUPERADMIN']);

// Low-level read permissions can support embedded lookups; they must not expand
// the visible workspace beyond the role contract used by the release gate.
const ROLE_PAGE_ALLOWLIST: Record<string, string[]> = {
  MANAGER: [...BASE_PAGES, 'dashboard', 'schedule', 'patients', 'analytics', 'inventory', 'staff', 'pricelist'],
  LAB: [...BASE_PAGES, 'lab', 'diagnostics-referrals', 'diagnostics-laboratories', 'diagnostics-results'],
  CASHIER: [...BASE_PAGES, 'cashier'],
  ACCOUNTANT: [...BASE_PAGES, 'finance', 'analytics', 'bi', 'audit', 'pricelist'],
  // Registration staff can handle bookings, patient intake and view the price
  // list. Their billing.write permission is action-scoped, not a Finance,
  // Cashier or clinic-subscription workspace grant.
  // Legacy RECEPTION and canonical RECEPTIONIST share the same narrow intake surface.
  RECEPTION: [...BASE_PAGES, 'schedule', 'reminders', 'patients', 'pricelist', 'diagnostics-referrals'],
  RECEPTIONIST: [...BASE_PAGES, 'schedule', 'reminders', 'patients', 'pricelist', 'diagnostics-referrals'],
};

export function pagesForCaller(permissions: readonly string[], role: string | null | undefined): string[] {
  const resolvedRole = String(role || '').toUpperCase();
  if (resolvedRole === 'PATIENT') {
    return ['profile', 'shop', 'school', 'help', 'notifications'];
  }

  // STUDENT is a learner role, not an ecosystem partner workspace. Keep the
  // page surface aligned with the canonical STUDENT role matrix instead of
  // inheriting partner-oriented BASE_PAGES such as diagnostics/settings.
  if (resolvedRole === 'STUDENT') {
    return ['shop', 'school', 'profile', 'help', 'notifications'];
  }

  // Super Admin is the operational platform identity.
  if (resolvedRole === 'SUPERADMIN') {
    return Array.from(new Set([
      ...BASE_PAGES,
      'admin', 'audit', 'agent-activity', 'ai-approvals', 'backup', 'analytics',
      'security', 'quality', 'platform-finance', 'ai-governance', 'support', 'bi',
    ]));
  }

  // Platform Owner is a governance identity, not a clinical or clinic operator.
  // It receives platform-wide oversight pages but never patient/medical/CRM pages.
  if (resolvedRole === 'PLATFORM_OWNER') {
    // Read-only platform aggregates and governance only. Raw partner/clinic
    // finance, clinical AI, diagnostics, support tickets and backups stay with
    // named operational Super Admins and domain specialists.
    return [
      'admin', 'audit', 'agent-activity', 'security', 'quality', 'bi',
      'profile', 'settings', 'help', 'notifications',
    ];
  }

  // Support staff use the dedicated ticket center. They do not need the
  // global analytics page or any clinic operational workspace to assist users.
  if (resolvedRole === 'SUPPORT') {
    return ['profile', 'settings', 'help', 'notifications'];
  }

  const partnerFamily = partnerPageFamily(resolvedRole);
  if (partnerFamily) {
    let partnerPages = [...PARTNER_ROLE_PAGES[partnerFamily]];
    if (partnerFamily === 'DIAGNOSTIC') {
      if (!['DIAGNOSTIC_OWNER', 'DIAGNOSTIC_ADMIN'].includes(resolvedRole)) {
        partnerPages = partnerPages.filter((page) => page !== 'diagnostics-settings');
      }
      if (!['DIAGNOSTIC_OWNER', 'DIAGNOSTIC_ADMIN', 'DIAGNOSTIC_MANAGER', 'DIAGNOSTIC_FINANCE', 'DIAGNOSTIC_QUALITY'].includes(resolvedRole)) {
        partnerPages = partnerPages.filter((page) => page !== 'diagnostics-statistics');
      }
    } else if (partnerFamily === 'MEDICAL_LAB') {
      if (!['MEDICAL_LAB_OWNER', 'MEDICAL_LAB_ADMIN'].includes(resolvedRole)) {
        partnerPages = partnerPages.filter((page) => page !== 'diagnostics-settings');
      }
      if (['MEDICAL_LAB_TECHNICIAN', 'MEDICAL_LAB_RECEPTION'].includes(resolvedRole)) {
        partnerPages = partnerPages.filter((page) => !['diagnostics-calendar', 'diagnostics-statistics'].includes(page));
      } else if (['MEDICAL_LAB_VALIDATOR', 'MEDICAL_LAB_DOCTOR'].includes(resolvedRole)) {
        partnerPages = partnerPages.filter((page) => page !== 'diagnostics-statistics');
      }
    } else if (partnerFamily === 'DENTAL_LAB' && !['DENTAL_LAB_OWNER', 'DENTAL_LAB_ADMIN'].includes(resolvedRole)) {
      partnerPages = partnerPages.filter((page) => page !== 'diagnostics-settings');
    }
    return Array.from(new Set([...BASE_PAGES, ...partnerPages]));
  }

  const pages = new Set([
    ...BASE_PAGES,
    ...pagesForPermissions(permissions),
    ...(role ? pagesForRole(resolvedRole) : []),
    ...(AI_APPROVAL_ROLES.has(resolvedRole) ? ['ai-approvals'] : []),
  ]);

  if (['OWNER', 'DIRECTOR', 'ADMIN', 'DOCTOR', 'ASSISTANT'].includes(resolvedRole)) {
    pages.add('diagnostics-referral-create');
  }

  // Read access supports embedded stock lookups; it does not grant clinical
  // users the full inventory management screen.
  if (resolvedRole === 'DOCTOR' || resolvedRole === 'ASSISTANT') pages.delete('inventory');

  // Managers may consume lab status data, but the full laboratory workbench is
  // not part of their role's visible workspace contract.
  if (resolvedRole === 'MANAGER') pages.delete('lab');

  // ASSISTANT supports assigned operational patient work, not the full clinical
  // chart, odontogram, treatment-plan or ICD-10 workspaces.
  if (resolvedRole === 'ASSISTANT') {
    for (const page of ['medical-card', 'dental-chart', 'treatment-plans', 'icd10']) pages.delete(page);
  }

  // Legacy clinic LAB uses lab/referral workflows; patient context is supplied
  // through those workflows rather than the clinic-wide patient CRM pages.
  if (resolvedRole === 'LAB') {
    for (const page of ['patients', 'medical-card', 'visits', 'dental-chart', 'documents', 'treatment-plans', 'icd10', 'inventory']) pages.delete(page);
  }

  // Clinic diagnostics.read supports referral/result workflows. It does not
  // grant operations belonging to separate diagnostic/lab organizations.
  // Partner roles returned above retain their own role-scoped page allowlists.
  if (['OWNER', 'DIRECTOR', 'ADMIN', 'DOCTOR', 'ASSISTANT', 'MANAGER', 'LAB'].includes(resolvedRole)) {
    for (const page of ['diagnostics-calendar', 'diagnostics-statistics', 'diagnostics-settings']) pages.delete(page);
  }

  const pageAllowlist = ROLE_PAGE_ALLOWLIST[resolvedRole];
  if (pageAllowlist) {
    const allowed = new Set(pageAllowlist);
    return Array.from(pages).filter((page) => allowed.has(page));
  }

  return Array.from(pages);
}

/** Derive visible CRM pages from a role's permission set. */
export function pagesForRole(role: string): string[] {
  return pagesForPermissions(
    String(role).toUpperCase() === 'SUPERADMIN' ? buildPermissionKeys(MATRIX['SUPERADMIN']) : ROLE_PERMISSIONS[String(role).toUpperCase()] || ROLE_PERMISSIONS[role] || [],
  );
}

// ─── Capability flags derived from permissions ───

export interface RoleCapabilities {
  canSeeSalary: boolean;
  canAddStaff: boolean;
  canSeeAudit: boolean;
  canBackup: boolean;
  canSeeReports: boolean;
  canSeeExpenses: boolean;
  canManageClinicSettings: boolean;
  canManageFinance: boolean;
  ownDataOnly: boolean;
  readOnly: boolean;
}

/**
 * Capability flags for an effective permission set.
 *
 * Most flags fall out of the permissions; `canBackup`, `ownDataOnly` and
 * `readOnly` have no permission key behind them and stay keyed on the role.
 */
/**
 * Payroll/individual compensation is more sensitive than clinic-wide billing.
 * Only a dedicated staff.read grant (or a platform wildcard) may include it
 * in a clinic-wide report.
 */
export function canViewClinicPayroll(permissions: readonly string[]): boolean {
  return permissions.includes('*') || permissions.includes('staff.read');
}

export function capabilitiesForPermissions(
  permissions: readonly string[],
  role: string,
): RoleCapabilities {
  const perms = new Set(permissions);
  const has = (key: string) => perms.has('*') || perms.has(key);
  const r = String(role || '').toUpperCase();
  return {
    canSeeSalary:            has('staff.read'),
    canAddStaff:             has('staff.write'),
    canSeeAudit:             has('audit.read'),
    canBackup:               r === 'SUPERADMIN' || r === 'OWNER' || r === 'DIRECTOR',
    canSeeReports:           has('analytics.read'),
    canSeeExpenses:          has('billing.manage'),
    canManageClinicSettings: has('settings.manage'),
    canManageFinance:        has('billing.manage'),
    ownDataOnly:             r === 'DOCTOR' || r === 'ASSISTANT',
    readOnly:                r === 'ASSISTANT' || r === 'STUDENT',
  };
}

export function capabilitiesForRole(role: string): RoleCapabilities {
  return capabilitiesForPermissions(permissionsForRole(role), role);
}

// ─── Role-to-module quick check ───

export function roleCanAccessModule(role: string, mod: Module): boolean {
  if (String(role).toUpperCase() === 'SUPERADMIN') return true;
  const perms = ROLE_PERMISSIONS[String(role).toUpperCase()] || ROLE_PERMISSIONS[role] || [];
  return perms.some((p) => p.startsWith(`${mod}.`));
}