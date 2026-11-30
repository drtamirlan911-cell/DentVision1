import { create } from 'zustand'
import { User, Clinic, UserRole, RoleCapabilities } from '@/types'
import * as api from '@/utils/api'
import { API_URL } from '@/utils/apiOrigin'
import { useGuestStore } from './guest.store'
import { useAIStore } from './ai.store'
import { INIT_CLINICS, INIT_USERS, gid } from '@/utils/constants'
import { selectWorkspaceContext, workspaceContextFrom } from '@/lib/workspaceContext'
import { useWorkspaceStore } from './workspace.store'

// ─── Role config (moved from AuthContext) ───

interface RoleConfig {
  label: string
  icon: string
  pages: string[]
  canSeeSalary?: boolean
  canSeeSuperAdmin?: boolean
  canAddStaff?: boolean
  canSeeAudit?: boolean
  canBackup?: boolean
  canSeeReports?: boolean
  canSeeExpenses?: boolean
  canManageClinicSettings?: boolean
  canManageFinance?: boolean
  ownDataOnly?: boolean
  readOnly?: boolean
  [key: string]: string | boolean | string[] | undefined
}

export const ORG_ROLES: Record<string, RoleConfig> = {
  owner: { label: 'Владелец', icon: '👔', pages: ['community', 'dashboard', 'schedule', 'patients', 'medical-card', 'visits', 'icd10', 'documents', 'finance', 'cashier', 'pricelist', 'lab', 'reminders', 'promotions', 'inventory', 'staff', 'audit', 'agent-activity', 'ai-approvals', 'backup', 'shop', 'school', 'analytics', 'settings', 'clinic-settings', 'billing', 'treatment-plans', 'dental-chart', 'diagnostics', 'diagnostics-referrals', 'diagnostics-centers', 'diagnostics-labs', 'diagnostics-results', 'profile', 'bi', 'patient-inbox', 'workflow'], canSeeSalary: true, canSeeSuperAdmin: true, canAddStaff: true, canSeeAudit: true, canBackup: true, canManageClinicSettings: true, canManageFinance: true },
  director: { label: 'Руководитель', icon: '👔', pages: ['community', 'dashboard', 'schedule', 'patients', 'medical-card', 'visits', 'icd10', 'documents', 'finance', 'cashier', 'pricelist', 'lab', 'reminders', 'promotions', 'inventory', 'staff', 'audit', 'agent-activity', 'ai-approvals', 'backup', 'shop', 'school', 'analytics', 'settings', 'clinic-settings', 'billing', 'treatment-plans', 'dental-chart', 'diagnostics', 'diagnostics-referrals', 'diagnostics-centers', 'diagnostics-labs', 'diagnostics-results', 'profile', 'bi', 'patient-inbox', 'workflow'], canSeeSalary: true, canSeeReports: true, canAddStaff: true, canSeeExpenses: true, canSeeAudit: true, canBackup: true, canManageClinicSettings: true, canManageFinance: true },
  admin: { label: 'Администратор', icon: '💼', pages: ['community', 'schedule', 'patients', 'medical-card', 'visits', 'icd10', 'documents', 'finance', 'cashier', 'pricelist', 'lab', 'reminders', 'promotions', 'inventory', 'staff', 'shop', 'school', 'analytics', 'settings', 'clinic-settings', 'billing', 'treatment-plans', 'dental-chart', 'diagnostics', 'diagnostics-referrals', 'diagnostics-results', 'profile', 'patient-inbox', 'workflow', 'ai-approvals'], canSeeSalary: false, canSeeExpenses: false, canAddStaff: true, canManageClinicSettings: true, canManageFinance: true },
  doctor: { label: 'Врач', icon: '👨‍⚕️', pages: ['community', 'schedule', 'patients', 'medical-card', 'visits', 'icd10', 'documents', 'lab', 'reminders', 'school', 'treatment-plans', 'dental-chart', 'diagnostics-referrals', 'diagnostics-results', 'profile', 'ai-approvals'], canSeeSalary: false, canSeeOwnSalary: true, ownDataOnly: true },
  assistant: { label: 'Ассистент', icon: '🤝', pages: ['community', 'schedule', 'patients', 'visits', 'documents', 'reminders', 'lab', 'shop', 'school', 'diagnostics-referrals', 'diagnostics-results', 'profile'], canSeeSalary: false, ownDataOnly: true, readOnly: true },
  reception: { label: 'Регистратор', icon: '📋', pages: ['schedule', 'patients', 'documents', 'reminders', 'shop', 'profile'], canAddStaff: false, readOnly: true },
  receptionist: { label: 'Регистратор', icon: '📋', pages: ['schedule', 'patients', 'documents', 'reminders', 'cashier', 'diagnostics-referrals', 'profile'] },
  cashier: { label: 'Кассир', icon: '💳', pages: ['cashier', 'profile'], canManageFinance: false, readOnly: false },
  accountant: { label: 'Бухгалтер', icon: '📊', pages: ['analytics', 'finance', 'bi', 'audit', 'pricelist', 'dashboard', 'profile'], canSeeSalary: false, canSeeAudit: true, canSeeReports: true, canSeeExpenses: true, canManageFinance: true },
  laboratory: { label: 'Лаборатория', icon: '🔬', pages: ['lab', 'shop', 'diagnostics', 'diagnostics-referrals', 'diagnostics-laboratories', 'diagnostics-results', 'profile'] },
  lab: { label: 'Лаборатория', icon: '🔬', pages: ['lab', 'shop', 'diagnostics', 'diagnostics-referrals', 'diagnostics-laboratories', 'diagnostics-results', 'profile'] },
  manager: { label: 'Менеджер', icon: '🧭', pages: ['dashboard', 'schedule', 'patients', 'analytics', 'inventory', 'staff', 'shop', 'profile'], canSeeReports: true, canAddStaff: true },
  intern: { label: 'Стажёр', icon: '🌱', pages: ['schedule', 'patients', 'visits', 'documents', 'school', 'profile'], ownDataOnly: true, readOnly: true },
  student: { label: 'Студент', icon: '🎓', pages: ['school', 'profile', 'help', 'notifications'], ownDataOnly: true, readOnly: true },
  diagnostic_center: { label: 'Диагностический центр', icon: '🔬', pages: ['diagnostics', 'diagnostics-referrals', 'diagnostics-centers', 'diagnostics-results', 'diagnostics-calendar', 'diagnostics-statistics', 'diagnostics-settings', 'profile'] },
  lab_diagnostic: { label: 'Лаборатория', icon: '🔬', pages: ['diagnostics', 'diagnostics-referrals', 'diagnostics-laboratories', 'diagnostics-results', 'diagnostics-calendar', 'diagnostics-statistics', 'diagnostics-settings', 'profile'] },
  patient: { label: 'Пациент', icon: 'patient', pages: ['profile', 'shop', 'school', 'help', 'notifications'] },
}

const PARTNER_ROLE_LABELS: Record<string, string> = {
  employer_owner: 'Владелец работодателя',
  employer_recruiter: 'Рекрутер',
  employer_viewer: 'Наблюдатель работодателя',
  'supplier.owner': 'Владелец поставщика',
  'supplier.manager': 'Управляющий поставщика',
  'supplier.seller': 'Продавец поставщика',
  supplier_owner: 'Владелец поставщика',
  supplier_manager: 'Управляющий поставщика',
  supplier_seller: 'Продавец поставщика',
  supplier_rep: 'Представитель поставщика',
  lecturer: 'Лектор',
  academy_owner: 'Владелец академии',
  job_seeker: 'Соискатель',
  diagnostic_owner: 'Владелец диагностического центра',
  diagnostic_admin: 'Администратор диагностического центра',
  diagnostic_manager: 'Управляющий диагностического центра',
  diagnostic_operator: 'Оператор диагностического центра',
  radiologist: 'Рентгенолог',
  radiology_technician: 'Рентген-лаборант',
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
};

export const PLATFORM_ROLES: Record<string, RoleConfig> = {
  superadmin: { label: 'Super Admin', icon: '⚙️', pages: ['admin', 'audit', 'agent-activity', 'ai-approvals', 'backup', 'analytics', 'settings', 'security', 'quality', 'diagnostics', 'diagnostics-centers', 'diagnostics-labs', 'platform-finance', 'ai-governance', 'support', 'profile', 'bi', 'help', 'notifications'], canSeeSalary: false, canSeeSuperAdmin: true, canAddStaff: false, canSeeAudit: true, canBackup: true, canManageClinicSettings: true, canManageFinance: true },
  support: { label: 'Поддержка', icon: '🛟', pages: ['help', 'analytics', 'settings', 'profile', 'notifications'] },
  developer: { label: 'Разработчик', icon: '🛠️', pages: ['admin', 'quality', 'analytics', 'settings', 'audit', 'agent-activity', 'ai-approvals', 'backup', 'profile', 'security'] },
  user: { label: 'Пользователь', icon: '👤', pages: ['shop', 'school', 'diagnostics', 'diagnostics-centers', 'diagnostics-labs', 'profile'] },
  verified: { label: 'Проверенный', icon: '✅', pages: ['shop', 'school', 'diagnostics', 'diagnostics-centers', 'diagnostics-labs', 'profile'] },
}

export function canManageClinicSettings(role: string | null | undefined): boolean {
  const r = normalizeRole(role)
  return r === 'owner' || r === 'director' || r === 'admin' || r === 'superadmin'
}

export function canAcceptPayment(role: string | null | undefined): boolean {
  const normalized = normalizeRole(role)
  return normalized === 'cashier' || normalized === 'accountant' || canManageClinicSettings(normalized)
}

function normalizeRole(role: string | undefined | null): string {
  const raw = String(role || 'user').trim().toLowerCase()
  if (raw === 'owner') return 'owner'
  return raw
}

interface Membership { id: string; clinicId: string; role: string; spec?: string | null; department?: string | null; status: string; joinedAt: string; clinic?: Clinic }
interface RegisterFormData { name?: string; firstName?: string; lastName?: string; city?: string; country?: string; phone?: string; email?: string; login: string; password: string; [key: string]: unknown }
interface StaffData { clinicId?: string; login?: string; password?: string; [key: string]: unknown }
const _seedStore: { clinics: Clinic[]; users: User[] } = { clinics: [...INIT_CLINICS], users: [...INIT_USERS] }

export interface WorkspaceContext {
  id: string; scopeType: string; scopeId: string; organizationId?: string;
  name: string; roleKey: string; roleLabel: string; personType?: string; permissions?: string[];
  logo?: string | null; joinedAt?: string; role?: string; level?: string;
  branchId?: string;
  clinic?: unknown; supplier?: unknown; academy?: unknown;
}

interface AuthState {
  user: User | null; token: string | null; refreshToken: string | null; clinic: Clinic | null; clinics: Membership[]; workspaceContexts: WorkspaceContext[]; activeWorkspace: WorkspaceContext | null; activeMembership: Membership | null; activeClinic: Clinic | null; permissions: string[]; pages: string[]; effectiveRole: string | null
  capabilities: { canSeeSalary: boolean; canAddStaff: boolean; canSeeAudit: boolean; canBackup: boolean; canSeeReports: boolean; canSeeExpenses: boolean; canManageClinicSettings: boolean; canManageFinance: boolean; ownDataOnly: boolean; readOnly: boolean }
  loading: boolean; error: string | null; _restoring: boolean; _restorePromise: Promise<void> | null
  login: (loginStr: string, password: string) => Promise<boolean>; loginWithGoogle: (idToken: string) => Promise<boolean>; logout: () => void; register: (formData: RegisterFormData) => Promise<boolean>; forgotPassword: (loginStr: string) => Promise<unknown>; refresh: () => Promise<void>; restoreSession: () => Promise<void>; setActiveClinic: (clinicId: string) => Promise<void>; switchClinic: (clinicId: string | null) => Promise<void>; switchWorkspace: (workspace: WorkspaceContext) => Promise<boolean>; addStaffMember: (staffData: StaffData) => Promise<User | false>; getClinicStaff: (clinicId: string) => User[]
  can: (action: string) => boolean; allClinics: Clinic[]; allUsers: User[]
}

function normalizeUser(raw: any) { if (!raw) return raw; const name = raw.name || [raw.firstName, raw.lastName].filter(Boolean).join(' ').trim() || raw.email; const photoUrl = raw.photoUrl || raw.avatar || undefined; return { ...raw, name, photoUrl, avatar: raw.avatar || photoUrl || undefined, platformRole: normalizeRole(raw.platformRole || raw.role), role: normalizeRole(raw.role) } }
function mapMemberships(raw: any[]): Membership[] { return (raw || []).map((m: any) => ({ id: m.id || m.clinicId, clinicId: m.clinicId, role: normalizeRole(m.role), spec: m.spec || null, department: m.department || null, status: m.status || 'active', joinedAt: m.joinedAt || new Date().toISOString(), clinic: m.clinic ? { ...m.clinic, type: m.clinic.type || 'clinic' } : null })) }
function mapActiveMembership(raw: any): Membership | null { if (!raw) return null; return mapMemberships([raw])[0] || null }
async function hydrateAuthFromMe() { const me = await api.getMe() as any; const user = normalizeUser(me.user); const memberships = mapMemberships(me.memberships || []); const activeMembership = pickActiveMembership(mapActiveMembership(me.activeMembership), memberships); return { user, memberships, activeMembership, permissions: me.permissions || [], pages: me.pages || [], effectiveRole: me.effectiveRole || null, capabilities: me.capabilities || { canSeeSalary: false, canAddStaff: false, canSeeAudit: false, canBackup: false, canSeeReports: false, canSeeExpenses: false, canManageClinicSettings: false, canManageFinance: false, ownDataOnly: false, readOnly: false } } }
function getTokenContext(token: string | null | undefined): Record<string, any> {
  try {
    const payload = token?.split('.')[1];
    if (!payload) return {};
    return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(payload.length / 4) * 4, '='))) || {};
  } catch { return {} }
}
function getTokenClinicId(token: string | null | undefined): string | null {
  return getTokenContext(token).clinicId || null;
}
function normalizeWorkspaceScopeType(value: unknown): string {
  const scope = String(value || '').trim().toUpperCase();
  if (scope === 'SUPPLIER_COMPANY') return 'SUPPLIER';
  if (scope === 'DENTAL_LAB' || scope === 'DENTAL_LABORATORY' || scope === 'MEDICAL_LAB' || scope === 'MEDICAL_LABORATORY') return 'LABORATORY';
  return scope;
}

function workspaceOrganizationTypeMatches(workspaceScopeType: unknown, tokenOrganizationType: unknown): boolean {
  const workspaceType = normalizeWorkspaceScopeType(workspaceScopeType);
  const organizationType = normalizeWorkspaceScopeType(tokenOrganizationType);
  if (!organizationType) return true;
  // A lecturer is a person-scoped workspace inside an ACADEMY organization.
  // The scope type and organization type intentionally differ in this one case.
  return workspaceType === organizationType
    || (workspaceType === 'LECTURER' && organizationType === 'ACADEMY');
}

function isExplicitGlobalWorkspaceToken(token: string | null | undefined): boolean {
  return getTokenContext(token).globalContext === true;
}

function hasWorkspaceIdentityClaims(token: string | null | undefined): boolean {
  const claims = getTokenContext(token);
  return Boolean(
    claims.clinicId
    || claims.organizationId
    || claims.organizationOriginalId
    || claims.supplierId
    || claims.lecturerId
    || claims.organizationType,
  );
}

function resolveWorkspaceFromToken(contexts: WorkspaceContext[], token: string | null | undefined): WorkspaceContext | null {
  const claims = getTokenContext(token);
  const orgId = claims.organizationId ? String(claims.organizationId) : null;
  const orgOriginalId = claims.organizationOriginalId ? String(claims.organizationOriginalId) : null;
  const orgType = normalizeWorkspaceScopeType(claims.organizationType);
  const clinicId = claims.clinicId ? String(claims.clinicId) : null;
  const supplierId = claims.supplierId ? String(claims.supplierId) : null;
  const lecturerId = claims.lecturerId ? String(claims.lecturerId) : null;
  const branchId = claims.branchId ? String(claims.branchId) : undefined;

  // Legacy entity scope and canonical Organization.id are one identity pair.
  // Never choose the first legacy match and never fall through to a different
  // organization when both claims are present but disagree.
  const legacyScope = supplierId
    ? { scopeType: 'SUPPLIER', scopeId: supplierId }
    : lecturerId
      ? { scopeType: 'LECTURER', scopeId: lecturerId }
      : clinicId
        ? { scopeType: 'CLINIC', scopeId: clinicId }
        : null;

  if (legacyScope) {
    const scopeMatches = contexts.filter((workspace) =>
      normalizeWorkspaceScopeType(workspace.scopeType) === legacyScope.scopeType
      && workspace.scopeId === legacyScope.scopeId,
    );
    const exactMatches = scopeMatches.filter((workspace) =>
      (!orgId || workspace.organizationId === orgId)
      && workspaceOrganizationTypeMatches(workspace.scopeType, orgType),
    );
    if (exactMatches.length === 1) return { ...exactMatches[0], ...(branchId ? { branchId } : {}) };
    return null;
  }

  if (orgId) {
    const organizationMatches = contexts.filter((workspace) =>
      workspace.organizationId === orgId
      && workspaceOrganizationTypeMatches(workspace.scopeType, orgType),
    );
    if (organizationMatches.length === 1) return { ...organizationMatches[0], ...(branchId ? { branchId } : {}) };
    return null;
  }

  if (orgOriginalId) {
    const originalMatches = contexts.filter((workspace) =>
      workspace.scopeId === orgOriginalId
      && workspaceOrganizationTypeMatches(workspace.scopeType, orgType),
    );
    if (originalMatches.length === 1) return { ...originalMatches[0], ...(branchId ? { branchId } : {}) };
  }

  // A branch ID is not an organization identity. Never select a workspace by
  // branch alone: that can bind the user to an unrelated organization.
  return null;
}

function syncWorkspaceReadModel(workspace: WorkspaceContext | null, fallbackPermissions: string[] = []): void {
  const store = useWorkspaceStore.getState();
  if (!workspace) {
    store.clearActiveWorkspace();
    return;
  }
  const contract = workspaceContextFrom(workspace, workspace.permissions || fallbackPermissions);
  store.setActiveWorkspace({
    id: workspace.id,
    scopeType: workspace.scopeType,
    organizationId: workspace.organizationId,
    branchId: workspace.branchId,
    name: workspace.name,
    roleKey: workspace.roleKey,
    roleLabel: workspace.roleLabel,
    permissions: workspace.permissions,
    participant: workspace.personType,
    dataScope: contract.dataScope,
  }, contract);
  store.setContextFocus('workspace', workspace.id, {
    organizationId: workspace.organizationId || null,
    branchId: workspace.branchId || null,
    roleKey: workspace.roleKey || null,
    scopeType: workspace.scopeType,
  });
}
function buildClinicFromMembership(m: Membership | null): Clinic | null { if (!m) return null; if (m.clinic) return m.clinic as Clinic; if (m.clinicId) return { id: m.clinicId, name: 'Клиника' } as Clinic; return null }
export function resolveRoleForAuthContext(
  activeMembership: Membership | null,
  user: User | null,
  activeWorkspace: WorkspaceContext | null = null,
): string {
  // The active IAM workspace is authoritative. A legacy ClinicMember row or a
  // global User.role may be stale, absent, or intentionally different (for
  // example, an accountant whose platform identity is STUDENT).
  const scopedRole = String(activeWorkspace?.roleKey || activeWorkspace?.role || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (scopedRole) {
    const clinicRole = scopedRole.startsWith('clinic.') ? scopedRole.slice('clinic.'.length) : scopedRole;
    const clinicAliases: Record<string, string> = {
      org_owner: 'owner',
      org_admin: 'admin',
      nurse: 'assistant',
      reception: 'receptionist',
    };
    return clinicAliases[clinicRole] || clinicRole;
  }

  return normalizeRole(activeMembership?.role || user?.platformRole || user?.role || 'user')
}
const LEGACY_ROLE_DISPLAY_LABELS: Record<string, string> = {
  cashier: 'Кассир',
  org_owner: 'Владелец',
  org_admin: 'Администратор',
  supplier_rep: 'Представитель поставщика',
  seller: 'Продавец',
  supplier: 'Поставщик',
  lecturer: 'Лектор',
  member: 'Участник',
  operator: 'Оператор',
  lab: 'Лаборант',
  nurse: 'Ассистент / медсестра',
  intern: 'Стажёр',
  laboratory_owner: 'Владелец лаборатории',
  laboratory_admin: 'Администратор лаборатории',
  laboratory_manager: 'Управляющий лаборатории',
  laboratory_technician: 'Лаборант',
  lab_diagnostic: 'Диагностическая лаборатория',
  developer: 'Разработчик',
  platform_admin: 'Платформа',
};

export function getRoleDisplayLabel(role: string | null | undefined): string {
  const rawRole = String(role || 'user').trim().toLowerCase();
  const firstRole = rawRole.split(',')[0].trim();
  // Clinic IAM contexts may use dotted keys (clinic.receptionist). Resolve
  // only the clinic namespace; preserve supplier/partner-specific identities.
  const lookupRole = firstRole.startsWith('clinic.') ? firstRole.slice('clinic.'.length) : firstRole;
  if (LEGACY_ROLE_DISPLAY_LABELS[lookupRole]) return LEGACY_ROLE_DISPLAY_LABELS[lookupRole];
  if (ORG_ROLES[lookupRole]) return ORG_ROLES[lookupRole].label;
  if (PARTNER_ROLE_LABELS[lookupRole]) return PARTNER_ROLE_LABELS[lookupRole];
  if (PLATFORM_ROLES[lookupRole]) return PLATFORM_ROLES[lookupRole].label;
  return lookupRole === 'user' || !lookupRole ? 'Участник' : lookupRole;
}

export function resolveRoleInfoForAuthContext(
  activeMembership: Membership | null,
  user: User | null,
  activeWorkspace: WorkspaceContext | null = null,
): RoleConfig {
  const resolvedRole = resolveRoleForAuthContext(activeMembership, user, activeWorkspace);
  if (ORG_ROLES[resolvedRole]) return ORG_ROLES[resolvedRole];

  const partnerLabel = PARTNER_ROLE_LABELS[resolvedRole];
  if (partnerLabel) return { label: partnerLabel, icon: 'partner', pages: [] };

  // Do not fall back to the global student's/admin's page set while an
  // organization workspace is active but its scoped role is not recognized.
  // Unknown scoped identities fail closed and retain the server's role label.
  if (activeWorkspace) {
    return {
      label: activeWorkspace.roleLabel || resolvedRole || 'Участник',
      icon: 'partner',
      pages: [],
    };
  }

  if (activeMembership) return ORG_ROLES.doctor;
  return PLATFORM_ROLES[resolvedRole] || PLATFORM_ROLES.user;
}
function pickActiveMembership(active: Membership | null, memberships: Membership[]): Membership | null {
  if (!active?.clinicId) return null
  return memberships.find((membership) => membership.clinicId === active.clinicId) || active
}

// The last started workspace selection owns the auth-store write. API token writes
// are guarded separately; this guard keeps stale responses from replacing the
// selected workspace, role, branch, page grants, or query scope.
let activeWorkspaceSwitchGeneration = 0

function invalidateWorkspaceSwitches(): void {
  activeWorkspaceSwitchGeneration += 1
  api.invalidateWorkspaceSwitchRequests?.()
}

async function applySignIn(set: (partial: Partial<AuthState>) => void, result: any): Promise<void> {
  const { accessToken, refreshToken } = result.tokens || result
  api.setTokens(accessToken, refreshToken)
  let workspaceContexts: WorkspaceContext[] = []
  try { workspaceContexts = (await api.getMyContexts()).contexts || [] } catch { /* workspace list is non-blocking; identity still fails closed */ }
  let user = normalizeUser(result.user)
  let memberships = mapMemberships(result.memberships || [])
  let activeMembership = pickActiveMembership(mapActiveMembership(result.activeMembership), memberships)
  let permissions: string[] = Array.isArray(result.permissions) ? result.permissions : []
  let pages: string[] = Array.isArray(result.pages) ? result.pages : []
  let effectiveRole: string | null = result.effectiveRole || null
  let capabilities = result.capabilities || { canSeeSalary: false, canAddStaff: false, canSeeAudit: false, canBackup: false, canSeeReports: false, canSeeExpenses: false, canManageClinicSettings: false, canManageFinance: false, ownDataOnly: false, readOnly: false }
  if (!user || result.memberships === undefined) {
    const me = await hydrateAuthFromMe()
    user = me.user
    memberships = me.memberships
    activeMembership = pickActiveMembership(me.activeMembership, memberships)
    permissions = me.permissions
    pages = me.pages
    effectiveRole = me.effectiveRole
    capabilities = me.capabilities
  }

  const explicitGlobalContext = isExplicitGlobalWorkspaceToken(accessToken)
  const hasIdentityClaims = hasWorkspaceIdentityClaims(accessToken)
  const activeWorkspace = explicitGlobalContext
    ? null
    : resolveWorkspaceFromToken(workspaceContexts, accessToken)
      || (!hasIdentityClaims
        ? workspaceContexts.find((workspace) => workspace.scopeType === 'CLINIC' && workspace.scopeId === activeMembership?.clinicId)
          || selectWorkspaceContext(workspaceContexts, {})
        : null)

  if (hasIdentityClaims && !activeWorkspace) {
    // A token-bound organization that cannot be reconciled with the caller's
    // current memberships must not fall back to a stale clinic membership or
    // retain pages from another context.
    activeMembership = null
    permissions = []
    pages = []
    effectiveRole = null
    capabilities = { canSeeSalary: false, canAddStaff: false, canSeeAudit: false, canBackup: false, canSeeReports: false, canSeeExpenses: false, canManageClinicSettings: false, canManageFinance: false, ownDataOnly: false, readOnly: false }
  } else if (explicitGlobalContext || activeWorkspace?.scopeType !== 'CLINIC') {
    activeMembership = null
  }

  const clinic = activeWorkspace?.scopeType === 'CLINIC' ? buildClinicFromMembership(activeMembership) : null
  api.setWorkspaceContext(activeWorkspace ? workspaceContextFrom(activeWorkspace, permissions) : null)
  syncWorkspaceReadModel(activeWorkspace, permissions)
  set({
    user, token: accessToken, refreshToken, clinic, clinics: memberships,
    workspaceContexts, activeWorkspace, activeMembership, activeClinic: clinic,
    permissions, pages, effectiveRole, capabilities, loading: false, error: null,
  })
  useGuestStore.getState().clearGuest()
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null, token: null, refreshToken: null, clinic: null, clinics: [], workspaceContexts: [], activeWorkspace: null, activeMembership: null, activeClinic: null, permissions: [], pages: [], effectiveRole: null,
  capabilities: { canSeeSalary: false, canAddStaff: false, canSeeAudit: false, canBackup: false, canSeeReports: false, canSeeExpenses: false, canManageClinicSettings: false, canManageFinance: false, ownDataOnly: false, readOnly: false },
  loading: false, error: null, _restoring: false, _restorePromise: null,
  can: (action: string) => { const s = get(); const ri = resolveRoleInfoForAuthContext(s.activeMembership, s.user, s.activeWorkspace); return ri ? !!ri[action] : false },
  allClinics: [..._seedStore.clinics], allUsers: [..._seedStore.users],

  restoreSession: async () => {
    invalidateWorkspaceSwitches()
    const stored = api.loadTokens(); if (!stored?.accessToken && !stored?.refreshToken) { set({ loading: false }); return }
    const inFlight = get()._restorePromise; if (inFlight) return inFlight
    const run = (async () => {
      set({ loading: true, _restoring: true });
      try {
        let me: Awaited<ReturnType<typeof hydrateAuthFromMe>>;
        try {
          me = await hydrateAuthFromMe();
        } catch (firstError) {
          // A reload can race a short-lived backend/DB hiccup. Refresh once and
          // retry /me before destroying an otherwise valid persisted session.
          // We still fail closed when both the original and refreshed session
          // cannot hydrate.
          if (!stored.refreshToken) throw firstError;
          await get().refresh();
          me = await hydrateAuthFromMe();
        }
        let accessToken = stored.accessToken;
        let refreshToken = stored.refreshToken;
        const tokenContext = getTokenContext(accessToken);
        const hasScopedNonClinicContext = Boolean(
          tokenContext.organizationId ||
          tokenContext.organizationOriginalId ||
          tokenContext.supplierId ||
          tokenContext.lecturerId ||
          tokenContext.organizationType,
        );
        const explicitGlobalContext = isExplicitGlobalWorkspaceToken(accessToken);
        // A partner/global workspace may coexist with clinic memberships.
        // Never repair a deliberately global or partner-scoped token by
        // switching to the first clinic membership.
        if (!explicitGlobalContext && me.activeMembership?.clinicId && !getTokenClinicId(accessToken) && !hasScopedNonClinicContext) {
          const switched = await api.switchClinic(me.activeMembership.clinicId);
          accessToken = switched.accessToken || accessToken;
          refreshToken = switched.refreshToken || refreshToken;
          api.setTokens(accessToken, refreshToken);
        }
        let workspaceContexts: WorkspaceContext[] = [];
        try { workspaceContexts = (await api.getMyContexts()).contexts || []; } catch { workspaceContexts = get().workspaceContexts; }
        const hasIdentityClaims = hasWorkspaceIdentityClaims(accessToken);
        const activeWorkspace = explicitGlobalContext
          ? null
          : resolveWorkspaceFromToken(workspaceContexts, accessToken)
            || (!hasIdentityClaims
              ? workspaceContexts.find((workspace) => workspace.scopeType === 'CLINIC' && workspace.scopeId === me.activeMembership?.clinicId)
                || selectWorkspaceContext(workspaceContexts, {})
              : null);
        const unresolvedIdentity = hasIdentityClaims && !activeWorkspace;
        const activeMembership = activeWorkspace?.scopeType === 'CLINIC' ? me.activeMembership : null;
        const permissions = unresolvedIdentity ? [] : me.permissions;
        const pages = unresolvedIdentity ? [] : me.pages;
        const effectiveRole = unresolvedIdentity ? null : me.effectiveRole || null;
        const capabilities = unresolvedIdentity
          ? { canSeeSalary: false, canAddStaff: false, canSeeAudit: false, canBackup: false, canSeeReports: false, canSeeExpenses: false, canManageClinicSettings: false, canManageFinance: false, ownDataOnly: false, readOnly: false }
          : me.capabilities;
        const clinic = activeWorkspace?.scopeType === 'CLINIC' ? buildClinicFromMembership(activeMembership) : null;
        api.setWorkspaceContext(activeWorkspace ? workspaceContextFrom(activeWorkspace, permissions) : null);
        syncWorkspaceReadModel(activeWorkspace, permissions);
        set({
          user: me.user, token: accessToken, refreshToken, clinic, clinics: me.memberships,
          workspaceContexts, activeWorkspace, activeMembership, activeClinic: clinic,
          permissions, pages, effectiveRole, capabilities,
        });
      } catch {
        api.clearTokens();
        api.setWorkspaceContext(null);
        syncWorkspaceReadModel(null, []);
        set({
          user: null, token: null, refreshToken: null, clinic: null, clinics: [],
          workspaceContexts: [], activeWorkspace: null, activeMembership: null,
          activeClinic: null, permissions: [], pages: [], effectiveRole: null,
          capabilities: {
            canSeeSalary: false, canAddStaff: false, canSeeAudit: false, canBackup: false,
            canSeeReports: false, canSeeExpenses: false, canManageClinicSettings: false,
            canManageFinance: false, ownDataOnly: false, readOnly: false,
          },
        });
      } finally { set({ loading: false, _restoring: false, _restorePromise: null }) }
    })();
    set({ _restorePromise: run }); return run
  },

  login: async (loginStr, password) => { invalidateWorkspaceSwitches(); set({ loading: true, error: null }); try { await applySignIn(set, await api.login(loginStr, password)); return true } catch (err) { set({ loading: false, error: (err as Error).message || 'Login failed' }); return false } },
  loginWithGoogle: async (idToken) => { invalidateWorkspaceSwitches(); set({ loading: true, error: null }); try { await applySignIn(set, await api.googleSignIn(idToken)); return true } catch (err) { set({ loading: false, error: (err as Error).message || 'Google sign-in failed' }); return false } },
  logout: () => { invalidateWorkspaceSwitches(); try { useAIStore.getState().resetAI() } catch { /* ignore */ }; api.clearTokens(); api.setWorkspaceContext(null); syncWorkspaceReadModel(null); set({ user: null, token: null, refreshToken: null, clinic: null, clinics: [], activeMembership: null, activeClinic: null, permissions: [], pages: [], effectiveRole: null, workspaceContexts: [], activeWorkspace: null, capabilities: { canSeeSalary: false, canAddStaff: false, canSeeAudit: false, canBackup: false, canSeeReports: false, canSeeExpenses: false, canManageClinicSettings: false, canManageFinance: false, ownDataOnly: false, readOnly: false }, loading: false, error: null }) },
  register: async (formData) => {
    invalidateWorkspaceSwitches()
    set({ loading: true, error: null })
    try {
      const result = await api.register(formData)
      const { accessToken, refreshToken } = result.tokens || result
      if (accessToken) api.setTokens(accessToken, refreshToken)

      let user = normalizeUser(result.user)
      let memberships = mapMemberships(result.memberships || [])
      let activeMembership = pickActiveMembership(mapActiveMembership(result.activeMembership), memberships)
      let permissions: string[] = Array.isArray(result.permissions) ? result.permissions : []
      let pages: string[] = Array.isArray(result.pages) ? result.pages : []
      let effectiveRole: string | null = result.effectiveRole || null
      let capabilities = result.capabilities || { canSeeSalary: false, canAddStaff: false, canSeeAudit: false, canBackup: false, canSeeReports: false, canSeeExpenses: false, canManageClinicSettings: false, canManageFinance: false, ownDataOnly: false, readOnly: false }

      if (accessToken && (!user || result.memberships === undefined)) {
        const me = await hydrateAuthFromMe()
        user = me.user
        memberships = me.memberships
        activeMembership = pickActiveMembership(me.activeMembership, memberships)
        permissions = me.permissions
        pages = me.pages
        effectiveRole = me.effectiveRole
        capabilities = me.capabilities
      }

      const workspaceContexts = ((await api.getMyContexts().catch(() => ({ contexts: [] }))).contexts || []) as WorkspaceContext[]
      const hasIdentityClaims = hasWorkspaceIdentityClaims(accessToken)
      const explicitGlobalContext = isExplicitGlobalWorkspaceToken(accessToken)
      const activeWorkspace = explicitGlobalContext
        ? null
        : resolveWorkspaceFromToken(workspaceContexts, accessToken)
          || (!hasIdentityClaims
            ? workspaceContexts.find((workspace) => workspace.scopeType === 'CLINIC' && workspace.scopeId === activeMembership?.clinicId)
              || selectWorkspaceContext(workspaceContexts, {})
            : null)

      if (hasIdentityClaims && !activeWorkspace) {
        activeMembership = null
        permissions = []
        pages = []
        effectiveRole = null
        capabilities = { canSeeSalary: false, canAddStaff: false, canSeeAudit: false, canBackup: false, canSeeReports: false, canSeeExpenses: false, canManageClinicSettings: false, canManageFinance: false, ownDataOnly: false, readOnly: false }
      } else if (explicitGlobalContext || activeWorkspace?.scopeType !== 'CLINIC') {
        activeMembership = null
      }

      const clinic = activeWorkspace?.scopeType === 'CLINIC' ? buildClinicFromMembership(activeMembership) : null
      api.setWorkspaceContext(activeWorkspace ? workspaceContextFrom(activeWorkspace, permissions) : null)
      syncWorkspaceReadModel(activeWorkspace, permissions)
      set({
        user, token: accessToken || null, refreshToken: refreshToken || null,
        clinic, clinics: memberships, workspaceContexts, activeWorkspace, activeMembership,
        activeClinic: clinic, permissions, pages, effectiveRole, capabilities,
        loading: false, error: null,
      })
      useGuestStore.getState().clearGuest()
      return true
    } catch (err) {
      set({ loading: false, error: (err as Error).message || 'Registration failed' })
      return false
    }
  },
  forgotPassword: async (loginStr) => { try { return await api.forgotPassword(loginStr) } catch { return { error: 'Ошибка соединения' } } },

  refresh: async () => {
    try {
      const stored = api.loadTokens(); if (!stored?.refreshToken) throw new Error('No refresh token')
      const res = await fetch(`${API_URL}/api/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: stored.refreshToken }) })
      if (!res.ok) throw new Error('Refresh failed')
      const raw = await res.json(); const data = raw.data || raw
      api.setTokens(data.accessToken, data.refreshToken); set({ token: data.accessToken, refreshToken: data.refreshToken })
    } catch (err) {
      api.clearTokens()
      api.setWorkspaceContext(null)
      syncWorkspaceReadModel(null)
      set({
        user: null, token: null, refreshToken: null, clinic: null, clinics: [],
        activeMembership: null, activeClinic: null, workspaceContexts: [],
        activeWorkspace: null, permissions: [], pages: [], effectiveRole: null,
        capabilities: {
          canSeeSalary: false, canAddStaff: false, canSeeAudit: false, canBackup: false,
          canSeeReports: false, canSeeExpenses: false, canManageClinicSettings: false,
          canManageFinance: false, ownDataOnly: false, readOnly: false,
        },
        loading: false, error: null,
      })
      throw err
    }
  },

  switchClinic: async (clinicId) => {
    const generation = ++activeWorkspaceSwitchGeneration
    api.invalidateWorkspaceSwitchRequests?.()
    try {
      const result = await api.switchClinic(clinicId);
      if (generation !== activeWorkspaceSwitchGeneration) return
      const token = result?.accessToken || get().token;
      const hasIdentityClaims = hasWorkspaceIdentityClaims(token);
      const resolvedWorkspace = resolveWorkspaceFromToken(get().workspaceContexts, token);
      let activeWorkspace: WorkspaceContext | null = null;
      if (clinicId) {
        if (hasIdentityClaims) {
          if (resolvedWorkspace?.scopeType !== 'CLINIC' || resolvedWorkspace.scopeId !== clinicId) {
            throw new Error('Серверный контекст клиники не совпадает с выбранной клиникой');
          }
          activeWorkspace = resolvedWorkspace;
        } else {
          const matches = get().workspaceContexts.filter(
            (workspace) => workspace.scopeType === 'CLINIC' && workspace.scopeId === clinicId,
          );
          activeWorkspace = matches.length === 1 ? matches[0] : null;
          if (!activeWorkspace) throw new Error('Не удалось однозначно подтвердить выбранную клинику');
        }
      } else if (hasIdentityClaims) {
        // Explicit null means the global/personal context. The backend must
        // actually remove organization claims; never display a cleared cabinet
        // while retaining a scoped token.
        throw new Error('Сервер не очистил активный контекст организации');
      }
      if (result?.accessToken) api.setTokens(result.accessToken, result.refreshToken ?? null);
      let activeMembership = activeWorkspace
        ? mapActiveMembership(result?.activeMembership)
        : null;
      if (activeMembership?.clinicId !== activeWorkspace?.scopeId) {
        activeMembership = activeWorkspace
          ? get().clinics.find((membership) => membership.clinicId === activeWorkspace?.scopeId) || null
          : null;
      }
      const clearingWorkspace = !clinicId;
      const emptyCapabilities = {
        canSeeSalary: false, canAddStaff: false, canSeeAudit: false, canBackup: false,
        canSeeReports: false, canSeeExpenses: false, canManageClinicSettings: false,
        canManageFinance: false, ownDataOnly: false, readOnly: false,
      };
      const permissions = Array.isArray(result?.permissions)
        ? result.permissions
        : clearingWorkspace ? [] : get().permissions;
      const pages = Array.isArray(result?.pages)
        ? result.pages
        : clearingWorkspace ? [] : get().pages;
      api.setWorkspaceContext(activeWorkspace ? workspaceContextFrom(activeWorkspace, permissions) : null);
      syncWorkspaceReadModel(activeWorkspace, permissions);
      set({
        token: result?.accessToken || get().token,
        refreshToken: result?.refreshToken ?? get().refreshToken,
        activeMembership,
        clinic: buildClinicFromMembership(activeMembership),
        activeClinic: buildClinicFromMembership(activeMembership),
        permissions,
        pages,
        effectiveRole: result?.effectiveRole || (clearingWorkspace
          ? get().user?.platformRole || get().user?.role || null
          : get().effectiveRole),
        capabilities: result.capabilities || (clearingWorkspace ? emptyCapabilities : get().capabilities),
        activeWorkspace,
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('dentvision:workspace-switched', {
          detail: activeWorkspace ? {
            id: activeWorkspace.id,
            scopeId: activeWorkspace.scopeId,
            scopeType: activeWorkspace.scopeType,
            organizationId: activeWorkspace.organizationId,
            branchId: activeWorkspace.branchId || null,
            name: activeWorkspace.name,
            roleLabel: activeWorkspace.roleLabel,
            roleKey: activeWorkspace.roleKey || null,
          } : null,
        }));
      }
    } catch (err) {
      if (generation !== activeWorkspaceSwitchGeneration) return
      set({ error: (err as Error).message || 'Failed to switch clinic' });
      throw err;
    }
  },
  switchWorkspace: async (workspace) => {
    const generation = ++activeWorkspaceSwitchGeneration;
    const previousToken = get().token;
    const previousRefreshToken = get().refreshToken;
    let replacedToken = false;
    try {
      const scopeId = ['SUPPLIER', 'LECTURER'].includes(normalizeWorkspaceScopeType(workspace.scopeType))
        ? workspace.scopeId
        : (workspace.organizationId || workspace.scopeId);
      const result = await api.switchWorkspace(workspace.scopeType, scopeId, workspace.branchId);
      if (generation !== activeWorkspaceSwitchGeneration) return false;
      if (result?.accessToken) {
        api.setTokens(result.accessToken, result.refreshToken ?? null);
        replacedToken = true;
      }
      const activeToken = result?.accessToken || get().token;
      const me = await hydrateAuthFromMe();
      if (generation !== activeWorkspaceSwitchGeneration) return false;

      let latestContexts: WorkspaceContext[];
      try {
        latestContexts = ((await api.getMyContexts()).contexts || []) as WorkspaceContext[];
      } catch {
        // A transient read failure may use the last membership snapshot, but
        // it must still pass the same full token-identity reconciliation.
        latestContexts = get().workspaceContexts;
      }
      if (generation !== activeWorkspaceSwitchGeneration) return false;

      const activeWorkspace = resolveWorkspaceFromToken(latestContexts, activeToken);
      if (!activeWorkspace) {
        throw new Error('Не удалось подтвердить активную организацию по серверному контексту');
      }

      const requestedScopeType = normalizeWorkspaceScopeType(workspace.scopeType);
      const requestedOrganizationId = String(workspace.organizationId || '').trim();
      if (
        normalizeWorkspaceScopeType(activeWorkspace.scopeType) !== requestedScopeType
        || activeWorkspace.scopeId !== workspace.scopeId
        || (requestedOrganizationId && activeWorkspace.organizationId !== requestedOrganizationId)
        || (workspace.branchId && activeWorkspace.branchId !== workspace.branchId)
      ) {
        throw new Error('Сервер вернул рабочее пространство, отличающееся от выбранного');
      }

      const activeMembership = activeWorkspace.scopeType === 'CLINIC'
        ? me.memberships.find((membership) => membership.clinicId === activeWorkspace.scopeId) || null
        : null;
      const permissions = Array.isArray(result?.permissions) ? result.permissions : me.permissions;
      const pages = Array.isArray(result?.pages) ? result.pages : me.pages;
      const capabilities = result?.capabilities || me.capabilities;
      api.setWorkspaceContext(workspaceContextFrom(activeWorkspace, permissions));
      syncWorkspaceReadModel(activeWorkspace, permissions);
      set({
        user: me.user,
        token: activeToken,
        refreshToken: result?.refreshToken ?? get().refreshToken,
        workspaceContexts: latestContexts,
        clinics: me.memberships,
        activeMembership,
        clinic: activeWorkspace.scopeType === 'CLINIC' ? buildClinicFromMembership(activeMembership) : null,
        activeClinic: activeWorkspace.scopeType === 'CLINIC' ? buildClinicFromMembership(activeMembership) : null,
        permissions,
        pages,
        effectiveRole: result?.effectiveRole || me.effectiveRole || null,
        capabilities,
        activeWorkspace,
        error: null,
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('dentvision:workspace-switched', {
          detail: {
            id: activeWorkspace.id,
            scopeId: activeWorkspace.scopeId,
            scopeType: activeWorkspace.scopeType,
            organizationId: activeWorkspace.organizationId,
            branchId: activeWorkspace.branchId || null,
            name: activeWorkspace.name,
            roleLabel: activeWorkspace.roleLabel,
            roleKey: activeWorkspace.roleKey || null,
          },
        }));
      }
      try { useAIStore.getState().resetAI() } catch { /* ignore */ }
      return true;
    } catch (err) {
      if (generation !== activeWorkspaceSwitchGeneration) return false;
      if (replacedToken) {
        if (previousToken) api.setTokens(previousToken, previousRefreshToken ?? null);
        else api.clearTokens();
      }
      set({ error: (err as Error).message || 'Failed to switch workspace' });
      throw err;
    }
  },
  setActiveClinic: async (clinicId) => { await get().switchClinic(clinicId) },
  addStaffMember: async (staffData) => { if (!staffData.clinicId || !staffData.login || !staffData.password) return false; try { const result = await api.upsertUser(staffData); if (result) { const newUser = { ...staffData, id: result.id || gid() } as User; _seedStore.users = [..._seedStore.users, newUser]; return newUser } } catch (err) { console.error('API addStaff failed:', err) } const newUser = { ...staffData, id: gid() } as User; _seedStore.users = [..._seedStore.users, newUser]; return newUser },
  getClinicStaff: (clinicId) => _seedStore.users.filter(u => u.clinicId === clinicId),
}))

export function useAuth() {
  const user = useAuthStore((s) => s.user); const workspaceContexts = useAuthStore((s) => s.workspaceContexts); const activeWorkspace = useAuthStore((s) => s.activeWorkspace); const clinic = useAuthStore((s) => s.clinic); const clinics = useAuthStore((s) => s.clinics); const activeMembership = useAuthStore((s) => s.activeMembership); const activeClinic = useAuthStore((s) => s.activeClinic); const permissions = useAuthStore((s) => s.permissions); const pages = useAuthStore((s) => s.pages); const effectiveRole = useAuthStore((s) => s.effectiveRole); const capabilities = useAuthStore((s) => s.capabilities); const loading = useAuthStore((s) => s.loading); const error = useAuthStore((s) => s.error); const login = useAuthStore((s) => s.login); const loginWithGoogle = useAuthStore((s) => s.loginWithGoogle); const logout = useAuthStore((s) => s.logout); const register = useAuthStore((s) => s.register); const forgotPassword = useAuthStore((s) => s.forgotPassword); const addStaffMember = useAuthStore((s) => s.addStaffMember); const getClinicStaff = useAuthStore((s) => s.getClinicStaff); const switchClinic = useAuthStore((s) => s.switchClinic); const switchWorkspace = useAuthStore((s) => s.switchWorkspace); const can = useAuthStore((s) => s.can); const allClinics = useAuthStore((s) => s.allClinics); const allUsers = useAuthStore((s) => s.allUsers)
  const role = resolveRoleForAuthContext(activeMembership, user, activeWorkspace) as UserRole; const roleInfo = resolveRoleInfoForAuthContext(activeMembership, user, activeWorkspace); const mode = activeWorkspace || activeMembership ? ('workspace' as const) : ('personal' as const)
  return { user, clinic, clinics, workspaceContexts, activeWorkspace, activeMembership, activeClinic, mode, loading, error, login, loginWithGoogle, logout, register, forgotPassword, addStaffMember, getClinicStaff, switchClinic, switchWorkspace, isAuthenticated: !!user, role, roleInfo, pages, capabilities, effectiveRole, permissions, can, allClinics, allUsers }
}
