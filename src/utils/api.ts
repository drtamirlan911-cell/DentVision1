// ═══════════════════════════════════════════════════════════════════
// DENTVISION API CLIENT — JWT authenticated
// ═══════════════════════════════════════════════════════════════════

import type {
  User,
  Clinic,
  Patient,
  Appointment,
  Receipt,
  LabOrder,
  Expense,
  InventoryItem,
  MedicalCard,
  Visit,
  Document,
  Promotion,
  Booking,
  Photo,
  Subscription,
  WaitingListItem,
  AuditLogEntry,
  ICD10Code,
  LoginResponse,
} from '../types';
import { normalizeAlertTone } from './alertTone';
import { API_URL } from './apiOrigin';
import { serializeSupplierOpsStatus } from '../lib/supplierOps';
import { beginWorkspaceRequest, getActiveWorkspaceContext, isWorkspaceRequestCurrent, setActiveWorkspaceContext } from '@/lib/workspaceContext';

// ─── Token Management ───
let _accessToken: string | null = null;
let _refreshToken: string | null = null;
let _refreshPromise: Promise<string> | null = null;
const workspaceSwitchGenerationRef = { current: 0 };
/** Invalidate in-flight workspace switches when the authenticated identity changes. */
export function invalidateWorkspaceSwitchRequests(): void {
  workspaceSwitchGenerationRef.current += 1;
}
/** Set the canonical active context used by context-aware API/AI requests. */
export function setWorkspaceContext(context: Parameters<typeof setActiveWorkspaceContext>[0]): void { setActiveWorkspaceContext(context); }
export function getWorkspaceContext(): ReturnType<typeof getActiveWorkspaceContext> { return getActiveWorkspaceContext(); }

const REMEMBER_KEY = 'dv_remember_me';

export function setRememberMe(remember: boolean): void {
  try { localStorage.setItem(REMEMBER_KEY, remember ? '1' : '0'); } catch { /* ignore */ }
}
export function getRememberMe(): boolean {
  try { return localStorage.getItem(REMEMBER_KEY) === '1'; } catch { return false; }
}
function tokenStorage(): Storage { try { return getRememberMe() ? localStorage : sessionStorage; } catch { return localStorage; } }
export function setTokens(access: string | null, refresh: string | null): void {
  _accessToken = access; _refreshToken = refresh;
  if (access && refresh) {
    // Keep the access/refresh pair tab-scoped. A single shared localStorage
    // refresh token is unsafe for parallel tabs/workspaces: refresh rotates the
    // server-side session, so one tab can invalidate another tab's token.
    try { sessionStorage.setItem('dv_tokens', JSON.stringify({ access, refresh })); } catch { /* ignore */ }
    // Remove the legacy shared refresh token so older state cannot be selected
    // by another tab after this version is loaded.
    try { localStorage.removeItem('dv_refresh'); } catch { /* ignore */ }
  } else {
    try { sessionStorage.removeItem('dv_tokens'); } catch { /* ignore */ }
    try { localStorage.removeItem('dv_refresh'); } catch { /* ignore */ }
  }
}
export function loadTokens(): { accessToken: string; refreshToken: string } | null {
  let accessToken = '';
  let refreshToken = '';
  try {
    const stored = sessionStorage.getItem('dv_tokens');
    if (stored) {
      const parsed = JSON.parse(stored);
      accessToken = typeof parsed?.access === 'string' ? parsed.access : '';
      refreshToken = typeof parsed?.refresh === 'string' ? parsed.refresh : '';
    }
  } catch { /* ignore */ }
  // Do not recover a refresh token from localStorage. Refresh tokens are bound
  // to a server session, and sharing one across tabs causes session rotation in
  // one tab to invalidate another tab. sessionStorage survives normal reloads
  // while keeping each browser context isolated.
  if (accessToken || refreshToken) {
    _accessToken = accessToken || _accessToken;
    _refreshToken = refreshToken || _refreshToken;
    return { accessToken: _accessToken || '', refreshToken: _refreshToken || '' };
  }
  try { const match = document.cookie.match(/(?:^|;\s*)accessToken=([^;]*)/); if (match) { _accessToken = match[1]; return { accessToken: match[1], refreshToken: '' }; } } catch { /* ignore */ }
  return null;
}
export function clearTokens(): void {
  invalidateWorkspaceSwitchRequests();
  _accessToken = null; _refreshToken = null;
  try { sessionStorage.removeItem('dv_tokens'); } catch { /* ignore */ }
  try { localStorage.removeItem('dv_refresh'); } catch { /* ignore */ }
  document.cookie = 'accessToken=; Path=/; Expires=Thu, 01 Jan 1970 00:00:01 GMT; SameSite=None; Secure';
  document.cookie = 'refreshToken=; Path=/; Expires=Thu, 01 Jan 1970 00:00:01 GMT; SameSite=None; Secure';
}
export function getAccessToken(): string | null { return _accessToken; }
export function getRefreshToken(): string | null { return _refreshToken; }

// ─── Token Refresh ───
async function refreshAccessToken(): Promise<string> {
  // A hard reload can leave the in-memory access token empty while the durable
  // refresh token is still present. Hydrate it here as a last line of defence
  // instead of sending an unauthenticated/stale request and surfacing
  // "Невалидный токен" from otherwise healthy protected endpoints.
  if (!_refreshToken) loadTokens();
  if (!_refreshToken) throw new Error('No refresh token');
  if (_refreshPromise) return _refreshPromise;
  _refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_URL}/api/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: _refreshToken }) });
      if (!res.ok) throw new Error('Refresh failed');
      const raw = await res.json(); const data = raw.data || raw;
      setTokens(data.accessToken, data.refreshToken); return data.accessToken;
    } catch (err) { clearTokens(); if (typeof window !== 'undefined') window.location.href = '/login'; throw err; }
    finally { _refreshPromise = null; }
  })();
  return _refreshPromise;
}
function clientTimezoneHeader(): string | null { try { const tz = Intl.DateTimeFormat().resolvedOptions().timeZone; return tz && typeof tz === 'string' ? tz : null; } catch { return null; } }

/**
 * Best-effort authenticated request for non-critical UI preferences.
 * A 401/5xx here must not invalidate an otherwise usable application session.
 */
export async function apiRequestOptional(path: string, options: RequestInit = {}): Promise<any | null> {
  if (!_accessToken && !_refreshToken) loadTokens();
  const headers: Record<string, string> = { ...options.headers as Record<string, string> };
  if (_accessToken) headers['Authorization'] = `Bearer ${_accessToken}`;
  const context = getActiveWorkspaceContext();
  if (context) {
    headers['X-DentVision-Workspace-Id'] = context.workspaceId;
    headers['X-DentVision-Role'] = context.roleKey;
    if (context.organizationId) headers['X-DentVision-Organization-Id'] = context.organizationId;
    if (context.branchId) headers['X-DentVision-Branch-Id'] = context.branchId;
    if (context.workflow.key !== 'workspace') headers['X-DentVision-Workflow'] = context.workflow.key;
  }
  const tz = clientTimezoneHeader(); if (tz) headers['X-Client-Timezone'] = tz;
  if (options.method && !['GET', 'HEAD', 'OPTIONS'].includes(options.method.toUpperCase())) {
    const csrfMatch = document.cookie.match(/(?:^|;\s*)dv_csrf=([^;]*)/);
    if (csrfMatch) headers['x-csrf-token'] = csrfMatch[1];
  }
  headers['Content-Type'] = 'application/json';
  try {
    const res = await fetch(`${API_URL}${path}`, { ...options, headers, credentials: 'include' });
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
}
export async function apiRequest(path: string, options: RequestInit = {}): Promise<any> {
  // Restore persisted credentials before the first request after a reload.
  // This is intentionally lazy so bootstrap/auth restoration cannot race with
  // child widgets such as DentCash, Marketplace, or CRM queries.
  if (!_accessToken && !_refreshToken) loadTokens();
  const headers: Record<string, string> = { ...options.headers as Record<string, string> };
  if (_accessToken) headers['Authorization'] = `Bearer ${_accessToken}`;
  const activeContext = getActiveWorkspaceContext();
  if (activeContext) {
    headers['X-DentVision-Workspace-Id'] = activeContext.workspaceId;
    headers['X-DentVision-Role'] = activeContext.roleKey;
    if (activeContext.organizationId) headers['X-DentVision-Organization-Id'] = activeContext.organizationId;
    if (activeContext.branchId) headers['X-DentVision-Branch-Id'] = activeContext.branchId;
    if (activeContext.workflow.key !== 'workspace') headers['X-DentVision-Workflow'] = activeContext.workflow.key;
  }
  const tz = clientTimezoneHeader(); if (tz) headers['X-Client-Timezone'] = tz;
  if (options.method && !['GET', 'HEAD', 'OPTIONS'].includes(options.method.toUpperCase())) { const csrfMatch = document.cookie.match(/(?:^|;\s*)dv_csrf=([^;]*)/); if (csrfMatch) headers['x-csrf-token'] = csrfMatch[1]; }
  if (typeof FormData !== 'undefined' && options.body instanceof FormData) {
    // Let the browser set the multipart boundary for binary uploads.
    delete headers['Content-Type'];
  } else if (!headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const finalOptions: RequestInit = { ...options, headers, credentials: 'include' };
  let res = await fetch(`${API_URL}${path}`, finalOptions); let data = await res.json();
  // A failed sign-in is not an expired authenticated session. Retrying the
  // login request through /refresh replaces the useful credential error with
  // a misleading "Session expired" message (especially in a clean browser).
  if (res.status === 401 && path !== '/api/auth/login') {
    try {
      const newToken = await refreshAccessToken();
      headers['Authorization'] = `Bearer ${newToken}`;
      res = await fetch(`${API_URL}${path}`, finalOptions);
      data = await res.json();
    } catch {
      throw new Error('Session expired. Please log in again.');
    }
  }
  if (!res.ok) { const err: any = new Error(data.error || data.message || `HTTP ${res.status}`); err.status = res.status; err.code = data.code; err.details = data.details; err.missingTypes = Array.isArray(data.missingTypes) ? data.missingTypes : []; throw err; }
  if (data && typeof data === 'object' && 'ok' in data && data.data !== undefined) return data.data;
  return data;
}

export async function login(loginStr: string, password: string): Promise<LoginResponse> { return apiRequest('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: loginStr, password }) }); }
export async function register(data: Partial<User> & { password: string; login?: string; name?: string }): Promise<any> { const name = String((data as any).name || '').trim(); const parts = name.split(/\s+/).filter(Boolean); const email = String((data as any).email || (data as any).login || '').trim().toLowerCase(); return apiRequest('/api/auth/register', { method: 'POST', body: JSON.stringify({ email, password: data.password, firstName: String((data as any).firstName || parts[0] || 'Пользователь').trim(), lastName: String((data as any).lastName || parts.slice(1).join(' ') || '').trim(), phone: (data as any).phone || undefined }) }); }
export async function getMe(): Promise<User> { return apiRequest('/api/auth/me'); }
export async function forgotPassword(login: string): Promise<any> { return apiRequest('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email: login }) }); }
export async function resetPassword(token: string, newPassword: string): Promise<any> { return apiRequest('/api/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, password: newPassword }) }); }
export async function getMyClinics(): Promise<any[]> { return apiRequest('/api/auth/my-clinics'); }
export async function switchClinic(clinicId: string | null): Promise<any> { return apiRequest('/api/auth/switch-clinic', { method: 'POST', body: JSON.stringify({ clinicId }) }); }
export async function createClinic(data: any): Promise<any> { return apiRequest('/api/auth/clinics', { method: 'POST', body: JSON.stringify(data) }); }

export interface CommercialTermSubscription { name:string; priceKzt:number; period:string; note?:string; }
export interface CommercialTerm {
  type:string; label:string; subscriptions:CommercialTermSubscription[];
  transaction:{ratePercent:number|null; minKzt:number; capKzt:number|null; basis:string; note?:string;
    volumeTiers?:Array<{gmvFromKzt?:number; ratePercent:number; label?:string; negotiatedRangePercent?:[number,number]}>};
  documents:string[];
  acquisitionModels?:Array<{name:string; dentVisionPercent:number; lecturerPercent:number}>;
}
export interface CommercialTermsResponse { version:string; effectiveDate:string; currency:'KZT'; disclosure:string; terms:CommercialTerm[]; }
export async function getPublicCommercialTerms():Promise<CommercialTermsResponse>{ const res=await apiRequest('/api/public/commercial-terms'); return res.data??res; }
export async function getPublicCommercialDocuments(type?:string):Promise<any[]>{ const res=await apiRequest(`/api/public/commercial-documents${type?`?type=${encodeURIComponent(type)}`:''}`); return res.data??res??[]; }
export async function getPublishedLegalConsentDocument(type: string, version?: string): Promise<{ type: string; templateType: string; title: string; version: string; locale: 'ru' | 'kk'; content: string; sha256: string; publishedAt: string | null }> { const query = version ? `?version=${encodeURIComponent(version)}` : ''; return apiRequest(`/api/public/legal-documents/${encodeURIComponent(type)}${query}`); }

export type SelfServiceOrganizationType = 'clinic' | 'dental_lab' | 'medical_lab' | 'diagnostic_center' | 'supplier' | 'academy' | 'employer';
export async function createSelfServiceOrganization(data: { type: SelfServiceOrganizationType; name: string; city?: string; address?: string; phone?: string; email?: string; taxId?: string }): Promise<any> { return apiRequest('/api/organizations/self-service', { method: 'POST', body: JSON.stringify(data) }); }
export async function joinClinic(data: { code?: string; clinicId?: string }): Promise<any> { return apiRequest('/api/auth/join-clinic', { method: 'POST', body: JSON.stringify(data) }); }
export async function lookupInvitation(code: string): Promise<any> { return apiRequest(`/api/auth/invitations/lookup?code=${encodeURIComponent(code)}`); }
export async function createDemoClinic(data?: { name?: string; city?: string; address?: string; phone?: string }): Promise<any> { return apiRequest('/api/auth/demo-clinic', { method: 'POST', body: JSON.stringify(data || {}) }); }
export async function getClinicBilling(): Promise<any> { return apiRequest('/api/clinic-billing/me'); }
export async function checkoutClinicBilling(plan: string, months = 1): Promise<any> { return apiRequest('/api/clinic-billing/checkout', { method: 'POST', body: JSON.stringify({ plan, months }) }); }
export async function confirmClinicBilling(paymentId: string): Promise<any> { return apiRequest('/api/clinic-billing/confirm', { method: 'POST', body: JSON.stringify({ paymentId }) }); }
export async function getClinicBillingPayment(paymentId: string): Promise<any> { return apiRequest(`/api/clinic-billing/payments/${paymentId}`); }
export function toBackendInviteRole(role?: string): string { const raw = String(role || 'doctor').toLowerCase(); if (raw === 'owner' || raw === 'director') return 'OWNER'; if (raw === 'admin' || raw === 'cashier') return 'ADMIN'; if (raw === 'assistant') return 'ASSISTANT'; if (raw === 'manager') return 'MANAGER'; if (raw === 'lab' || raw === 'laboratory') return 'LAB'; if (raw === 'student' || raw === 'intern') return 'STUDENT'; return 'DOCTOR'; }
export async function createInvitation(data: { clinicId: string; email?: string; role?: string; spec?: string; expiresInDays?: number }): Promise<any> { return apiRequest(`/api/clinics/${encodeURIComponent(data.clinicId)}/invite`, { method: 'POST', body: JSON.stringify({ email: data.email || undefined, role: toBackendInviteRole(data.role), expiresInDays: data.expiresInDays ?? 7 }) }); }
export async function getInvitation(code: string): Promise<any> { return apiRequest(`/api/auth/invitations/lookup?code=${code}`); }
export async function getClinics(): Promise<Clinic[]> { const res = await apiRequest('/api/clinics'); return res.data || res; }
export async function getClinic(clinicId: string): Promise<Clinic> { return apiRequest(`/api/clinics/${clinicId}`); }
export async function updateClinic(clinicId: string, data: Partial<Clinic> & { settings?: import('../types').ClinicSettings }): Promise<Clinic> { return apiRequest(`/api/clinics/${clinicId}`, { method: 'PATCH', body: JSON.stringify(data) }); }
export async function getClinicSettings(clinicId: string): Promise<{ clinic: Clinic; settings: import('../types').ClinicSettings }> { return apiRequest(`/api/clinics/${clinicId}/settings`); }
export async function getMyContexts(): Promise<{ contexts: any[] }> { return apiRequest('/api/iam/me/contexts'); }

export type RoleOnboardingStep = "welcome" | "setup" | "tour" | "checklist";
export interface RoleOnboardingProgress {
  id: string | null;
  contextKey: string;
  roleKey: string;
  currentStep: RoleOnboardingStep;
  wizardStep: number;
  tourStep: number;
  completedSteps: string[];
  welcomeDismissed: boolean;
  tourCompleted: boolean;
  updatedAt: string | null;
}
export interface RoleOnboardingProgressPatch {
  completedStep?: string;
  completedSteps?: string[];
  currentStep?: RoleOnboardingStep;
  wizardStep?: number;
  tourStep?: number;
  welcomeDismissed?: boolean;
  tourCompleted?: boolean;
}
export async function getRoleOnboardingProgress(): Promise<RoleOnboardingProgress> {
  const result = await apiRequest("/api/onboarding/progress");
  return result?.progress || result?.data?.progress || result?.data || result;
}
export async function updateRoleOnboardingProgress(patch: RoleOnboardingProgressPatch): Promise<RoleOnboardingProgress> {
  const result = await apiRequest("/api/onboarding/progress", {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
  return result?.progress || result?.data?.progress || result?.data || result;
}

export async function switchWorkspace(scopeType: string, scopeId: string, branchId?: string): Promise<any> {
  return switchContext(scopeType, scopeId, branchId);
}
export interface OrganizationMe { organization: any; person: any; branches: any[]; canManageLegal: boolean }
export async function getMyOrganization(): Promise<OrganizationMe> { return apiRequest('/api/organizations/me'); }
export async function getPartnerLabWorkspace(organizationId: string): Promise<any> {
  return apiRequest(`/api/organizations/partner-lab-workspace?organizationId=${encodeURIComponent(organizationId)}`);
}
export async function getSuperadminPartnerWorkspaces(type: 'DIAGNOSTIC_CENTER' | 'LABORATORY'): Promise<any[]> {
  return apiRequest(`/api/organizations/platform/partner-workspaces?type=${encodeURIComponent(type)}`);
}
export async function updateMyOrganization(data: Record<string, unknown>): Promise<any> { return apiRequest('/api/organizations/me', { method: 'PATCH', body: JSON.stringify(data) }); }
export async function submitMyOrganizationVerification(): Promise<any> { return apiRequest('/api/organizations/me/verification', { method: 'POST', body: JSON.stringify({}) }); }
export async function createMyOrganizationLegalPackage(data: {
  legalName: string; bin: string; director: string; address: string; iban: string;
}): Promise<any> {
  return apiRequest('/api/organizations/me/legal', { method: 'POST', body: JSON.stringify(data) });
}
export async function getMyOrganizationLegalProfile(): Promise<any | null> {
  const result = await apiRequest('/api/organizations/me/legal');
  return result?.data ?? null;
}
export async function getMyPartnerLegalProfile(): Promise<any | null> {
  const result = await apiRequestOptional('/api/partner/legal/partner');
  return result?.data ?? null;
}
export async function updateMyPartnerLegalProfile(data: Partial<{
  legalName: string; bin: string; director: string; address: string; iban: string; phone: string; email: string;
}>): Promise<any> {
  return apiRequest('/api/partner/legal/partner', { method: 'PUT', body: JSON.stringify(data) });
}
export async function getMyPartnerLegalDocuments(): Promise<any[]> {
  const result = await apiRequest('/api/partner/legal/documents');
  return Array.isArray(result) ? result : [];
}
export async function getMyPartnerLegalDocument(documentId: string): Promise<any> {
  return apiRequest(`/api/partner/legal/documents/${encodeURIComponent(documentId)}`);
}
export async function exportMyPartnerLegalDocument(documentId: string): Promise<any> {
  return apiRequest(`/api/partner/legal/documents/${encodeURIComponent(documentId)}/export?format=json`);
}
export async function regenerateMyPartnerLegalDocuments(): Promise<any> {
  return apiRequest('/api/partner/legal/documents/regenerate', { method: 'POST', body: JSON.stringify({}) });
}
export async function getMyPartnerLegalInvoices(): Promise<any[]> {
  const result = await apiRequest('/api/partner/legal/invoices');
  return Array.isArray(result) ? result : [];
}
export async function getMyPartnerLegalHistory(): Promise<any[]> {
  const result = await apiRequest('/api/partner/legal/history');
  return Array.isArray(result) ? result : [];
}

export async function listBranches(params: { organizationId?: string; clinicId?: string } = {}, signal?: AbortSignal): Promise<any[]> { const q = new URLSearchParams(); if (params.organizationId) q.set('organizationId', params.organizationId); if (params.clinicId) q.set('clinicId', params.clinicId); const res = await apiRequest(`/api/branches${q.toString() ? `?${q}` : ''}`, { signal }); return Array.isArray(res) ? res : (res?.data || []); }
export async function createBranch(data: { organizationId: string; clinicId?: string | null; name: string; code?: string; city?: string; address?: string; phone?: string; settings?: unknown }): Promise<any> { return apiRequest('/api/branches', { method: 'POST', body: JSON.stringify(data) }); }
export async function updateBranch(id: string, data: Record<string, unknown>): Promise<any> { return apiRequest(`/api/branches/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) }); }
export async function searchPartnerClinicDirectory(city?: string): Promise<any[]> {
  const query = new URLSearchParams();
  if (city?.trim()) query.set('city', city.trim());
  const result = await apiRequest(`/api/partner-network/clinic-directory${query.size ? `?${query}` : ''}`);
  return Array.isArray(result) ? result : (result?.data || []);
}
export async function getPartnerClinicDiscoveryVisibility(organizationId: string): Promise<boolean> {
  const result = await apiRequest(`/api/partner-network/clinic-discovery-visibility?organizationId=${encodeURIComponent(organizationId)}`);
  return result?.enabled === true || result?.data?.enabled === true;
}
export async function setPartnerClinicDiscoveryVisibility(organizationId: string, enabled: boolean): Promise<any> {
  return apiRequest('/api/partner-network/clinic-discovery-visibility', {
    method: 'PATCH',
    body: JSON.stringify({ organizationId, enabled }),
  });
}
export async function createPartnerAgreement(connectionId: string, organizationId: string, terms: Record<string, unknown>): Promise<any> {
  return apiRequest(`/api/partner-network/connections/${encodeURIComponent(connectionId)}/agreements`, {
    method: 'POST',
    body: JSON.stringify({ organizationId, terms }),
  });
}
export async function submitPartnerAgreement(connectionId: string, agreementId: string, organizationId: string): Promise<any> {
  return apiRequest(`/api/partner-network/connections/${encodeURIComponent(connectionId)}/agreements/${encodeURIComponent(agreementId)}/submit`, {
    method: 'POST',
    body: JSON.stringify({ organizationId }),
  });
}
export async function decidePartnerAgreement(connectionId: string, agreementId: string, organizationId: string, decision: 'ACCEPT' | 'REJECT'): Promise<any> {
  return apiRequest(`/api/partner-network/connections/${encodeURIComponent(connectionId)}/agreements/${encodeURIComponent(agreementId)}/decision`, {
    method: 'POST',
    body: JSON.stringify({ organizationId, decision }),
  });
}
export async function cancelPartnerAgreement(connectionId: string, agreementId: string, organizationId: string): Promise<any> {
  return apiRequest(`/api/partner-network/connections/${encodeURIComponent(connectionId)}/agreements/${encodeURIComponent(agreementId)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ organizationId }),
  });
}
export async function getPartnerReferralAssignmentOptions(organizationId: string, clinicBranchId: string): Promise<any[]> {
  const query = new URLSearchParams({ organizationId, clinicBranchId });
  const result = await apiRequest(`/api/partner-network/connections/assignment-options?${query.toString()}`);
  return Array.isArray(result) ? result : (result?.data || []);
}
export async function getPartnerConnections(organizationId: string): Promise<any[]> {
  const result = await apiRequest(`/api/partner-network/connections?organizationId=${encodeURIComponent(organizationId)}`);
  return Array.isArray(result) ? result : (result?.data || []);
}
export async function requestPartnerConnection(fromOrganizationId: string, toOrganizationId: string, message?: string): Promise<any> {
  return apiRequest('/api/partner-network/connections', {
    method: 'POST',
    body: JSON.stringify({ fromOrganizationId, toOrganizationId, message }),
  });
}
export async function decidePartnerConnection(id: string, organizationId: string, decision: 'ACCEPT' | 'REJECT'): Promise<any> {
  return apiRequest(`/api/partner-network/connections/${encodeURIComponent(id)}/decision`, {
    method: 'POST',
    body: JSON.stringify({ organizationId, decision }),
  });
}
export async function updatePartnerConnectionStatus(id: string, organizationId: string, status: 'ACTIVE' | 'PAUSED' | 'TERMINATED'): Promise<any> {
  return apiRequest(`/api/partner-network/connections/${encodeURIComponent(id)}/status`, {
    method: 'POST',
    body: JSON.stringify({ organizationId, status }),
  });
}
export async function getPartnerConnectionScopeOptions(connectionId: string, organizationId: string): Promise<any> {
  const result = await apiRequest(`/api/partner-network/connections/${encodeURIComponent(connectionId)}/scope-options?organizationId=${encodeURIComponent(organizationId)}`);
  return result?.data || result;
}
export async function proposePartnerConnectionScopes(id: string, organizationId: string, scopes: Array<{ clinicBranchId?: string | null; partnerWorkLocationId?: string | null; serviceCategories?: string[] }>): Promise<any> {
  return apiRequest(`/api/partner-network/connections/${encodeURIComponent(id)}/scopes/propose`, {
    method: 'POST',
    body: JSON.stringify({ organizationId, scopes }),
  });
}
export async function decidePartnerConnectionScopeProposal(id: string, proposalId: string, organizationId: string, decision: 'APPROVE' | 'REJECT'): Promise<any> {
  return apiRequest(`/api/partner-network/connections/${encodeURIComponent(id)}/scopes/${encodeURIComponent(proposalId)}/decision`, {
    method: 'POST',
    body: JSON.stringify({ organizationId, decision }),
  });
}
export async function getPartnerLocationHostRequests(organizationId: string): Promise<any[]> {
  const result = await apiRequest(`/api/partner-network/host-requests?organizationId=${encodeURIComponent(organizationId)}`);
  return Array.isArray(result) ? result : (result?.data || []);
}
export async function requestPartnerLocationHostApproval(locationId: string): Promise<any> {
  return apiRequest(`/api/partner-network/locations/${encodeURIComponent(locationId)}/host-request`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}
export async function decidePartnerLocationHostRequest(locationId: string, decision: 'APPROVE' | 'REJECT' | 'REVOKE'): Promise<any> {
  return apiRequest(`/api/partner-network/locations/${encodeURIComponent(locationId)}/host-decision`, {
    method: 'POST',
    body: JSON.stringify({ decision }),
  });
}
export async function getPartnerLocationServiceCandidates(locationId: string): Promise<any> {
  const result = await apiRequest(`/api/partner-network/locations/${encodeURIComponent(locationId)}/service-candidates`);
  return result?.data || result;
}
export async function setPartnerLocationServices(locationId: string, services: Array<{
  vertical: string;
  serviceId: string;
  priceMinorOverride: string | null;
  turnaroundValue: number | null;
  turnaroundUnit: string | null;
}>): Promise<any> {
  return apiRequest(`/api/partner-network/locations/${encodeURIComponent(locationId)}/services`, {
    method: 'PUT',
    body: JSON.stringify({ services }),
  });
}
export async function getPartnerWorkLocations(organizationId: string): Promise<any[]> {
  const result = await apiRequest(`/api/partner-network/locations?organizationId=${encodeURIComponent(organizationId)}`);
  return Array.isArray(result) ? result : (result?.data || []);
}
export async function createPartnerWorkLocation(data: Record<string, unknown> & { organizationId: string }): Promise<any> {
  return apiRequest('/api/partner-network/locations', { method: 'POST', body: JSON.stringify(data) });
}
export async function updatePartnerWorkLocation(id: string, patch: Record<string, unknown>): Promise<any> {
  return apiRequest(`/api/partner-network/locations/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}
export async function submitPartnerWorkLocation(id: string): Promise<any> {
  return apiRequest(`/api/partner-network/locations/${encodeURIComponent(id)}/submit`, { method: 'POST', body: JSON.stringify({}) });
}
export async function archivePartnerWorkLocation(id: string): Promise<any> {
  return apiRequest(`/api/partner-network/locations/${encodeURIComponent(id)}/archive`, { method: 'POST', body: JSON.stringify({}) });
}
export async function searchPartnerDirectory(params: { city?: string; category?: string; service?: string; serviceId?: string; partnerType?: string; latitude?: number; longitude?: number; radiusKm?: number } = {}): Promise<any[]> {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => { if (value !== undefined && value !== '') query.set(key, String(value)); });
  const result = await apiRequest(`/api/partner-network/directory${query.size ? `?${query}` : ''}`);
  return Array.isArray(result) ? result : (result?.data || []);
}
export async function setDefaultBranch(id: string): Promise<any> { return apiRequest(`/api/branches/${encodeURIComponent(id)}/default`, { method: 'POST', body: JSON.stringify({}) }); }
export async function setBranchMemberActive(branchId: string, userId: string, active: boolean): Promise<any> { return apiRequest(`/api/branches/${encodeURIComponent(branchId)}/members/${encodeURIComponent(userId)}/status`, { method: 'PATCH', body: JSON.stringify({ active }) }); }
export async function openBranchWorkspace(id: string): Promise<any> { return apiRequest(`/api/branches/${encodeURIComponent(id)}/workspace`, { method: 'POST', body: JSON.stringify({}) }); }
export async function getBranchMembers(id: string): Promise<any[]> { const res = await apiRequest(`/api/branches/${encodeURIComponent(id)}/members`); return Array.isArray(res) ? res : (res?.data || []); }
export async function assignBranchMember(branchId: string, userId: string): Promise<any> { return apiRequest(`/api/branches/${encodeURIComponent(branchId)}/members/${encodeURIComponent(userId)}`, { method: 'POST', body: JSON.stringify({}) }); }
export async function unassignBranchMember(branchId: string, userId: string): Promise<any> { return apiRequest(`/api/branches/${encodeURIComponent(branchId)}/members/${encodeURIComponent(userId)}`, { method: 'DELETE' }); }
export async function switchContext(scopeType: string, scopeId?: string, branchId?: string): Promise<any> {
  // Last-started workspace switch wins. An older network response must never
  // overwrite the newer workspace's credentials merely because it completed later.
  const generation = beginWorkspaceRequest(workspaceSwitchGenerationRef);
  const result = await apiRequest('/api/iam/switch-context', {
    method: 'POST',
    body: JSON.stringify({ scopeType, scopeId, branchId }),
  });
  // Context switching is a credential mutation, not just a data request.
  // Persist only the latest scoped token centrally so every workspace (including
  // supplier and diagnostics cabinets) survives navigation and hard reload safely.
  if (result?.accessToken && isWorkspaceRequestCurrent(workspaceSwitchGenerationRef, generation)) {
    setTokens(result.accessToken, result.refreshToken ?? null);
  }
  return result;
}
export async function getOrganizationPersons(organizationId: string): Promise<any[]> { const res = await getPersons({ organizationId, limit: 200 }); return Array.isArray(res?.data) ? res.data : []; }
async function supplierFetch(path: string, token: string, options: RequestInit = {}): Promise<any> { const res = await fetch(`${API_URL}${path}`, { ...options, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(options.headers as Record<string, string>) } }); const data = await res.json(); if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`); const payload = data.data !== undefined ? data.data : data; if (Array.isArray(payload) || !payload || typeof payload !== 'object') return payload; return { ...payload, ...(data.refundPending !== undefined ? { refundPending: data.refundPending } : {}), ...(data.code ? { responseCode: data.code } : {}) }; }
export const supplierWs = { me: (t: string) => supplierFetch('/api/supplier/me', t), updateMe: (t: string, b: Record<string, unknown>) => supplierFetch('/api/supplier/me', t, { method: 'PATCH', body: JSON.stringify(b) }), documents: (t: string) => supplierFetch('/api/supplier/documents', t), addDocument: (t: string, b: Record<string, unknown>) => supplierFetch('/api/supplier/documents', t, { method: 'POST', body: JSON.stringify(b) }), deleteDocument: (t: string, id: string) => supplierFetch(`/api/supplier/documents/${encodeURIComponent(id)}`, t, { method: 'DELETE' }), products: (t: string) => supplierFetch('/api/supplier/products', t), createProduct: (t: string, b: Record<string, unknown>) => supplierFetch('/api/supplier/products', t, { method: 'POST', body: JSON.stringify(b) }), updateProduct: (t: string, id: string, b: Record<string, unknown>) => supplierFetch(`/api/supplier/products/${id}`, t, { method: 'PATCH', body: JSON.stringify(b) }), deleteProduct: (t: string, id: string) => supplierFetch(`/api/supplier/products/${id}`, t, { method: 'DELETE' }), wallet: (t: string) => supplierFetch('/api/supplier/wallet', t), analytics: (t: string) => supplierFetch('/api/supplier/analytics', t), dashboard: (t: string) => supplierFetch('/api/supplier/dashboard', t), insights: (t: string) => supplierFetch('/api/supplier/insights', t), orders: (t: string) => supplierFetch('/api/supplier/orders', t), updateOrderStatus: (t: string, id: string, status: string) => supplierFetch(`/api/supplier/orders/${id}/status`, t, { method: 'PATCH', body: JSON.stringify({ status }) }), createPromotion: (t: string, b: Record<string, unknown>) => supplierFetch('/api/supplier/promotions', t, { method: 'POST', body: JSON.stringify(b) }), cashbackRules: (t: string) => supplierFetch('/api/supplier/cashback-rules', t), upsertCashbackRule: (t: string, b: Record<string, unknown>) => supplierFetch('/api/supplier/cashback-rules', t, { method: 'PUT', body: JSON.stringify(b) }), deleteCashbackRule: (t: string, id: string) => supplierFetch(`/api/supplier/cashback-rules/${id}`, t, { method: 'DELETE' }), requestPayout: (t: string, b: Record<string, unknown>, idempotencyKey: string = crypto.randomUUID()) => supplierFetch('/api/supplier/payouts', t, { method: 'POST', headers: { 'Idempotency-Key': idempotencyKey }, body: JSON.stringify(b) }), createShipment: (t: string, id: string, b: Record<string, unknown>) => supplierFetch(`/api/supplier/orders/${id}/shipments`, t, { method: 'POST', body: JSON.stringify(b) }), confirmDelivery: (t: string, id: string, b: Record<string, unknown>) => supplierFetch(`/api/supplier/orders/${id}/delivery-confirmation`, t, { method: 'POST', body: JSON.stringify(b) }), deliveryZones: (t: string) => supplierFetch('/api/supplier/delivery-zones', t), createDeliveryZone: (t: string, b: Record<string, unknown>) => supplierFetch('/api/supplier/delivery-zones', t, { method: 'POST', body: JSON.stringify(b) }), updateDeliveryZone: (t: string, id: string, b: Record<string, unknown>) => supplierFetch(`/api/supplier/delivery-zones/${encodeURIComponent(id)}`, t, { method: 'PUT', body: JSON.stringify(b) }), deactivateDeliveryZone: (t: string, id: string) => supplierFetch(`/api/supplier/delivery-zones/${encodeURIComponent(id)}`, t, { method: 'DELETE' }), orderFulfillment: (t: string, id: string) => supplierFetch(`/api/supplier/orders/${id}/fulfillment`, t), respondToReturn: (t: string, id: string, b: Record<string, unknown>) => supplierFetch(`/api/supplier/returns/${id}/respond`, t, { method: 'POST', body: JSON.stringify(b) }), team: (t: string) => supplierFetch('/api/supplier/team', t), removeMember: (t: string, id: string) => supplierFetch(`/api/supplier/team/${encodeURIComponent(id)}`, t, { method: 'DELETE' }) };
async function lecturerFetch(path: string, token: string, options: RequestInit = {}): Promise<any> { const res = await fetch(`${API_URL}${path}`, { ...options, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(options.headers as Record<string, string>) } }); const data = await res.json(); if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`); return data.data !== undefined ? data.data : data; }
export const lecturerWs = { register: (b: Record<string, unknown> = {}) => apiRequest('/api/lecturer/register', { method: 'POST', body: JSON.stringify(b) }), me: (t: string) => lecturerFetch('/api/lecturer/me', t), updateMe: (t: string, b: Record<string, unknown>) => lecturerFetch('/api/lecturer/me', t, { method: 'PATCH', body: JSON.stringify(b) }), courses: (t: string) => lecturerFetch('/api/lecturer/courses', t), createCourse: (t: string, b: Record<string, unknown>) => lecturerFetch('/api/lecturer/courses', t, { method: 'POST', body: JSON.stringify(b) }), updateCourse: (t: string, id: string, b: Record<string, unknown>) => lecturerFetch(`/api/lecturer/courses/${id}`, t, { method: 'PATCH', body: JSON.stringify(b) }), deleteCourse: (t: string, id: string) => lecturerFetch(`/api/lecturer/courses/${id}`, t, { method: 'DELETE' }), wallet: (t: string) => lecturerFetch('/api/lecturer/wallet', t), analytics: (t: string) => lecturerFetch('/api/lecturer/analytics', t), requestPayout: (t: string, b: Record<string, unknown>, idempotencyKey: string = crypto.randomUUID()) => lecturerFetch('/api/lecturer/payouts', t, { method: 'POST', headers: { 'Idempotency-Key': idempotencyKey }, body: JSON.stringify(b) }) };
export async function saveClinicSettings(clinicId: string, settings: import('../types').ClinicSettings): Promise<any> { return apiRequest(`/api/clinics/${clinicId}/settings`, { method: 'PUT', body: JSON.stringify(settings) }); }
export interface ClinicStaffMember { id: string; name: string; role: string; spec?: string | null; avatar?: string | null; joinedAt?: string; }
export async function getClinicStaff(clinicId: string): Promise<ClinicStaffMember[]> { if (!clinicId) return []; const clinic = await apiRequest(`/api/clinics/${clinicId}`); const members = Array.isArray(clinic?.members) ? clinic.members : []; return members.filter((m: any) => m?.user?.id).map((m: any) => ({ id: m.user?.id, name: [m.user?.firstName, m.user?.lastName].filter(Boolean).join(' ').trim() || 'Без имени', role: String(m.role || '').toLowerCase() === 'owner' ? 'director' : String(m.role || '').toLowerCase() === 'cashier' ? 'admin' : String(m.role || '').toLowerCase(), spec: m.user?.spec || null, avatar: m.user?.avatar || null, email: m.user?.email || null, phone: m.user?.phone || null, commissionPercent: m.commissionPercent ?? 30, baseSalary: m.baseSalary ?? 0, payType: m.payType || 'commission', joinedAt: m.joinedAt })); }
function collection<T>(response: T[] | { data?: T[]; items?: T[] } | null | undefined): T[] { if (Array.isArray(response)) return response; if (!response || typeof response !== 'object') return []; if (Array.isArray((response as any).data)) return (response as any).data; if (Array.isArray((response as any).items)) return (response as any).items; return []; }
function mapReceipt(raw: any): Receipt { const statusRaw = String(raw?.status || '').toUpperCase(); const status = statusRaw === 'PAID' || raw?.status === 'paid' || raw?.status === 'completed' ? 'paid' : statusRaw === 'PARTIAL' ? 'partial' : statusRaw === 'OVERDUE' || statusRaw === 'UNPAID' || statusRaw === 'PENDING' ? 'debt' : (raw?.status as Receipt['status']) || 'debt'; return { id: raw.id, clinicId: raw.clinicId, patientId: raw.patientId, patientName: raw.patientName, doctorId: raw.doctorId, date: raw.paidAt ? String(raw.paidAt).slice(0, 10) : raw.date || (raw.createdAt ? String(raw.createdAt).slice(0, 10) : ''), status, total: Number(raw.total ?? raw.amount ?? 0), amount: Number(raw.amount ?? raw.total ?? 0), payMethod: raw.payMethod || raw.paymentMethod, paymentType: raw.paymentType, notes: raw.notes, service: raw.service, appointmentId: raw.appointmentId, items: Array.isArray(raw.items) ? raw.items : [], toothNumber: raw.toothNumber ?? raw.items?.[0]?.tooth, createdAt: raw.createdAt }; }
export async function getPatients(clinicId: string): Promise<Patient[]> { return collection<Patient>(await apiRequest('/api/patients?limit=200')); }
export interface IinLookup { derived: { birthDate: string | null; gender: 'male' | 'female' | null }; existing: { id: string; name: string; phone: string } | null }
export async function lookupPatientByIin(iin: string): Promise<IinLookup> { return apiRequest(`/api/patients/lookup?iin=${encodeURIComponent(iin)}`); }
export async function searchPatients(query: string): Promise<Patient[]> { return collection<Patient>(await apiRequest(`/api/patients?limit=50&search=${encodeURIComponent(query)}`)); }
export async function getPatient(id: string): Promise<Patient> { return apiRequest(`/api/patients/${id}`); }
export async function getPatientSummary(patientId: string): Promise<any> { return apiRequest(`/api/patients/${patientId}/summary`); }
export async function requestCrossClinicAccess(receivingPatientId: string): Promise<{ requested: true }> { return apiRequest('/api/cross-clinic/request', { method: 'POST', body: JSON.stringify({ receivingPatientId }) }); }
export async function getCrossClinicStatus(receivingPatientId: string): Promise<{ status: 'none' | 'pending' | 'approved' | 'declined' }> { return apiRequest(`/api/cross-clinic/status/${receivingPatientId}`); }
export interface CrossClinicHistoryBlock { sourceClinic: { id: string; name: string }; approvedAt: string | null; visits: Array<{ id: string; date: string; diagnosis: string | null; complaints: string | null; treatment: unknown; notes: string | null }>; treatmentPlans: Array<{ id: string; title: string; status: string; items: unknown; createdAt: string }>; medicalHistory: unknown; images: Array<{ id: string; type: string; name: string | null; url: string | null; createdAt: string }>; documents: Array<{ id: string; type: string; name: string | null; url: string | null; createdAt: string }>; }
export async function getCrossClinicHistory(receivingPatientId: string): Promise<CrossClinicHistoryBlock[]> { return apiRequest(`/api/cross-clinic/history/${receivingPatientId}`); }
export interface CrossClinicAccessGrantView { id: string; status: 'PENDING' | 'APPROVED' | 'DECLINED' | 'REVOKED' | 'EXPIRED'; requestedAt: string; respondedAt: string | null; sourceClinic: { id: string; name: string }; receivingClinic: { id: string; name: string }; }
export async function getAccessRequests(): Promise<CrossClinicAccessGrantView[]> { return apiRequest('/api/patient-portal/access-requests'); }
export async function approveAccessRequest(grantId: string): Promise<{ approved: true }> { return apiRequest(`/api/patient-portal/access-requests/${grantId}/approve`, { method: 'POST' }); }
export async function declineAccessRequest(grantId: string): Promise<{ declined: true }> { return apiRequest(`/api/patient-portal/access-requests/${grantId}/decline`, { method: 'POST' }); }
export async function getAccessGrants(): Promise<CrossClinicAccessGrantView[]> { return apiRequest('/api/patient-portal/access-grants'); }
export async function revokeAccessGrant(grantId: string): Promise<{ revoked: true }> { return apiRequest(`/api/patient-portal/access-grants/${grantId}/revoke`, { method: 'POST' }); }
export interface CrossClinicAccessLogEntry { id: string; receivingClinicName: string; accessedBy: string; dataCategory: string; createdAt: string; }
export async function getCrossClinicAccessLog(): Promise<CrossClinicAccessLogEntry[]> { return apiRequest('/api/patient-portal/access-log'); }
export async function getAppointments(clinicId: string): Promise<Appointment[]> {
  const params = new URLSearchParams({ limit: '500' });
  if (clinicId) params.set('clinicId', clinicId);
  const rows = collection<Appointment>(await apiRequest(`/api/appointments?${params.toString()}`));
  // The backend normally serializes YYYY-MM-DD, but older records/alternate
  // deployments can return an ISO timestamp. Normalize at the API boundary so
  // Schedule's day/week selectors never silently hide valid appointments.
  return rows.map((row: any) => ({
    ...row,
    date: row?.date ? String(row.date).slice(0, 10) : row?.date,
    time: row?.time ? String(row.time).slice(0, 5) : '09:00',
  }));
}
export async function checkAppointmentConflicts(params: { doctorId?: string; date: string; time: string; duration?: number; excludeId?: string; patientId?: string; chairId?: string }): Promise<{ hasConflict: boolean; conflicts: Appointment[] }> { const q = new URLSearchParams(); Object.entries(params).forEach(([k, v]) => { if (v != null && v !== '') q.set(k, String(v)); }); return apiRequest(`/api/appointments/conflicts?${q}`); }
export async function getReceipts(clinicId: string): Promise<Receipt[]> { return collection(await apiRequest('/api/billing/invoices?limit=200')).map(mapReceipt); }
export async function getFinanceReport(params: { from?: string; to?: string } = {}): Promise<any> { const q = new URLSearchParams(); if (params.from) q.set('from', params.from); if (params.to) q.set('to', params.to); const qs = q.toString(); return apiRequest(`/api/billing/reports${qs ? `?${qs}` : ''}`); }
export interface DoctorPayrollVisit { appointmentId: string; date: string; time?: string | null; patientName?: string; services: Array<{ name: string; price: number; matCost: number }>; gross: number; matCost: number; net: number; earned: number; }
export interface DoctorPayrollPayload { from: string; to: string; payroll: { userId: string; name: string; role: string; percent: number; visits: number; gross: number; matCost: number; net: number; earned: number; visitDetails: DoctorPayrollVisit[]; }; }
export async function getMyPayroll(params: { from?: string; to?: string } = {}): Promise<DoctorPayrollPayload> { const q = new URLSearchParams(); if (params.from) q.set('from', params.from); if (params.to) q.set('to', params.to); const qs = q.toString(); return apiRequest(`/api/billing/my-payroll${qs ? `?${qs}` : ''}`); }
export async function getLabOrders(clinicId: string): Promise<LabOrder[]> { return collection<LabOrder>(await apiRequest('/api/lab-orders')); }
export async function getExpenses(clinicId: string): Promise<Expense[]> { return collection<Expense>(await apiRequest('/api/crm/expenses')); }
export async function getInventory(clinicId: string): Promise<InventoryItem[]> { const rows = collection<any>(await apiRequest('/api/inventory')); return rows.map((r) => ({ ...r, min: r.min ?? r.minimum ?? 0, minQuantity: r.minQuantity ?? r.minimum ?? 0, cost: r.cost ?? r.price ?? 0, unit: r.unit || 'шт' })); }
export async function getPromotions(clinicId: string): Promise<Promotion[]> { return collection<Promotion>(await apiRequest('/api/crm/promotions')); }
export async function getBookings(clinicId: string): Promise<Booking[]> { return collection<Booking>(await apiRequest('/api/crm/bookings')); }
export async function confirmBooking(id: string): Promise<any> { return apiRequest(`/api/crm/bookings/${id}/confirm`, { method: 'POST', body: '{}' }); }
export async function upsertPatient(data: Partial<Patient>): Promise<any> { return apiRequest('/api/patients', { method: 'POST', body: JSON.stringify(data) }); }
export async function upsertAppointment(data: Partial<Appointment> & { force?: boolean }): Promise<any> { return apiRequest('/api/appointments', { method: 'POST', body: JSON.stringify(data) }); }
export async function upsertReceipt(data: Partial<Receipt>): Promise<any> { const payload = { ...data, amount: data.amount ?? data.total, items: data.items || (data.service ? [{ name: data.service, price: data.total || data.amount || 0, qty: 1 }] : []), status: data.status === 'paid' || data.status === 'completed' ? 'PAID' : data.status === 'partial' ? 'PARTIAL' : 'PENDING' }; const created = await apiRequest('/api/billing/invoices', { method: 'POST', body: JSON.stringify(payload) }); if ((data.status === 'paid' || data.status === 'completed') && created?.id) { try { await apiRequest(`/api/billing/invoices/${created.id}/pay`, { method: 'POST', body: '{}' }); } catch { /* ignore */ } } return mapReceipt(created); }
export async function upsertLabOrder(data: Partial<LabOrder>): Promise<any> { return apiRequest('/api/lab-orders', { method: 'POST', body: JSON.stringify(data) }); }
export async function updateLabOrderStatus(id: string, status: string): Promise<any> { return apiRequest(`/api/lab-orders/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }); }
export async function requestLabOrderRemake(id: string, reason: string): Promise<any> { return apiRequest(`/api/lab-orders/${id}/remake-request`, { method: 'POST', body: JSON.stringify({ reason }) }); }
export async function acceptLabOrderDelivery(id: string, note?: string): Promise<any> {
  return apiRequest(`/api/lab-orders/${id}/acceptance`, {
    method: 'POST',
    body: JSON.stringify({ note: note?.trim() || undefined }),
  });
}
export async function upsertExpense(data: Partial<Expense>): Promise<any> { return apiRequest('/api/crm/expenses', { method: 'POST', body: JSON.stringify(data) }); }
function inventoryPayload(data: Partial<InventoryItem>): Record<string, unknown> { const out: Record<string, unknown> = { ...data }; if (data.minQuantity !== undefined || data.min !== undefined) out.minimum = data.minQuantity ?? data.min ?? 0; const cost = (data as any).cost ?? (data as any).price; if (cost !== undefined) out.price = cost; delete out.id; return out; }
export async function createInventoryItem(data: Partial<InventoryItem>): Promise<any> { return apiRequest('/api/inventory', { method: 'POST', body: JSON.stringify({ quantity: 0, ...inventoryPayload(data) }) }); }
export async function updateInventoryItem(id: string, data: Partial<InventoryItem>): Promise<any> { return apiRequest(`/api/inventory/${id}`, { method: 'PATCH', body: JSON.stringify(inventoryPayload(data)) }); }
export async function upsertInventoryItem(data: Partial<InventoryItem>): Promise<any> { return data.id ? updateInventoryItem(String(data.id), data) : createInventoryItem(data); }
export async function adjustInventoryItem(id: string, delta: number, note?: string): Promise<any> { return apiRequest(`/api/inventory/${id}/adjust`, { method: 'POST', body: JSON.stringify({ delta, note }) }); }
export interface InventorySuggestion { key: string; source: 'clinic' | 'shop' | 'preset' | 'catalog'; name: string; category: string | null; unit: string | null; price: number | null; supplier: string | null; sku: string | null; productId: string | null; existingItemId: string | null; existingQuantity: number | null; stock: number | null; }
export async function getInventorySuggestions(q: string, limit = 12): Promise<InventorySuggestion[]> { const res = await apiRequest(`/api/inventory/suggest?q=${encodeURIComponent(q)}&limit=${limit}`); return (res?.suggestions || []) as InventorySuggestion[]; }
export interface MarketingContext { clinicName: string; city: string | null; topServices: Array<{ name: string; count: number; averagePrice: number }>; neglectedServices: string[]; activePromotions: Array<{ title: string; description: string | null; discountPercent: number; endsAt: string | null }>; busiestMonth: { month: string; appointments: number } | null; quietestMonth: { month: string; appointments: number } | null; frequentDiagnoses: Array<{ code: string; count: number }>; doctorCount: number; appointmentsAnalysed: number; }
export interface ContentIdea { title: string; format: 'post' | 'reels' | 'story' | 'carousel'; hook: string; caption: string; hashtags: string[]; callToAction: string; basedOn: string; }
export interface ContentPlan { ideas: ContentIdea[]; context: MarketingContext; deterministic: boolean; }
export async function getMarketingContext(): Promise<MarketingContext> { return apiRequest('/api/marketing/context'); }
export interface StoredIdea extends ContentIdea { id: string; position: number; edited: boolean; coverUrl: string | null; slideUrls: string[]; }
export interface StoredPlan { id: string; title: string; tone: string | null; deterministic: boolean; createdAt: string; ideas: StoredIdea[]; context: MarketingContext; }
export interface PlanSummary { id: string; title: string; deterministic: boolean; ideaCount: number; createdAt: string; }
export interface ImageQuota { used: number; limit: number; remaining: number; configured: boolean; }
export async function generateContentPlan(count = 6, tone?: string): Promise<StoredPlan> { return apiRequest('/api/marketing/content-plan', { method: 'POST', body: JSON.stringify({ count, tone }) }); }
export async function listContentPlans(limit = 20): Promise<PlanSummary[]> { return collection(await apiRequest(`/api/marketing/content-plans?limit=${limit}`)); }
export async function getContentPlan(id: string): Promise<StoredPlan> { return apiRequest(`/api/marketing/content-plans/${id}`); }
export async function deleteContentPlan(id: string): Promise<void> { await apiRequest(`/api/marketing/content-plans/${id}`, { method: 'DELETE' }); }
export async function updateContentIdea(id: string, patch: { title?: string; hook?: string; caption?: string; hashtags?: string[]; callToAction?: string }): Promise<StoredIdea> { return apiRequest(`/api/marketing/content-ideas/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }); }
export async function getImageQuota(): Promise<ImageQuota> { return apiRequest('/api/marketing/image-quota'); }
export async function generateIdeaCover(id: string): Promise<StoredIdea> { return apiRequest(`/api/marketing/content-ideas/${id}/cover`, { method: 'POST' }); }
export async function generateIdeaCarousel(id: string, slides = 3): Promise<StoredIdea> { return apiRequest(`/api/marketing/content-ideas/${id}/carousel`, { method: 'POST', body: JSON.stringify({ slides }) }); }
export interface StockRuleLine { id?: string; itemId: string; quantity: number; item?: { id: string; name: string; unit: string | null; quantity: number }; }
export interface StockRule { id: string; scope: 'always' | 'service' | 'diagnosis'; matchKey: string; label: string | null; active: boolean; items: StockRuleLine[]; }
export async function getStockRules(): Promise<StockRule[]> { return collection(await apiRequest('/api/stock-rules')); }
export async function saveStockRule(data: { scope: 'always' | 'service' | 'diagnosis'; matchKey?: string; label?: string | null; active?: boolean; items: Array<{ itemId: string; quantity: number }> }): Promise<StockRule> { return apiRequest('/api/stock-rules', { method: 'POST', body: JSON.stringify(data) }); }
export async function deleteStockRule(id: string): Promise<void> { await apiRequest(`/api/stock-rules/${id}`, { method: 'DELETE' }); }
export interface StockDeductionPreviewLine { itemId: string; itemName: string; unit: string | null; quantity: number; available: number; sources: string[]; }
export async function previewStockDeduction(serviceCodes: string[], diagnosis?: string): Promise<StockDeductionPreviewLine[]> { const params = new URLSearchParams(); if (serviceCodes.length) params.set('services', serviceCodes.join(',')); if (diagnosis) params.set('diagnosis', diagnosis); return collection(await apiRequest(`/api/stock-rules/preview?${params.toString()}`)); }
export interface InventoryMovementRow { id: string; delta: number; reason: string; refType: string | null; refId: string | null; note: string | null; createdAt: string; }
export async function getInventoryMovements(id: string, limit = 50): Promise<InventoryMovementRow[]> { return collection(await apiRequest(`/api/inventory/${id}/movements?limit=${limit}`)); }
export async function upsertUser(data: Partial<User> & { clinicId?: string; password?: string; login?: string }): Promise<any> { const clinicId = data.clinicId; if (clinicId) { const name = String(data.name || '').trim(); const parts = name.split(/\s+/).filter(Boolean); return upsertClinicStaff(clinicId, { email: String(data.email || data.login || ''), password: data.password, firstName: (data as any).firstName || parts[0] || name || 'Сотрудник', lastName: (data as any).lastName || parts.slice(1).join(' ') || '', name, phone: data.phone, role: data.role, spec: data.spec }); } return apiRequest('/api/auth/register', { method: 'POST', body: JSON.stringify(data) }); }
export async function upsertSubscription(data: Partial<Subscription>): Promise<any> { return Promise.resolve({ ok: true }); }
export async function uploadPhoto(data: Partial<Photo>): Promise<any> { return apiRequest('/api/medical/images', { method: 'POST', body: JSON.stringify(data) }); }
export async function getPatientImages(patientId: string): Promise<any[]> { return collection(await apiRequest(`/api/medical/images/${patientId}`)); }
export async function upsertPromotion(data: Partial<Promotion>): Promise<any> { return apiRequest('/api/crm/promotions', { method: 'POST', body: JSON.stringify(data) }); }
export async function upsertBooking(data: Partial<Booking>): Promise<any> { return apiRequest('/api/crm/bookings', { method: 'POST', body: JSON.stringify(data) }); }
export async function deletePromotion(id: string): Promise<any> { return apiRequest(`/api/crm/promotions/${id}`, { method: 'DELETE' }); }
export async function getPriceList(): Promise<any[]> { return collection(await apiRequest('/api/crm/price-list')); }
export async function upsertPriceListItem(data: { serviceCode: string; price: number; name?: string; matCost?: number; active?: boolean }): Promise<any> { return apiRequest('/api/crm/price-list', { method: 'POST', body: JSON.stringify(data) }); }
export async function addPriceListService(data: { name: string; price: number; category?: string; matCost?: number }): Promise<any> { const slug = String(data.name || 'service').toLowerCase().replace(/[^a-z0-9а-яё]+/gi, '_').replace(/^_|_$/g, '').slice(0, 40) || 'service'; const serviceCode = `custom_${slug}_${Date.now().toString(36)}`; return upsertPriceListItem({ serviceCode, price: Number(data.price), name: data.category ? `${data.category} · ${data.name}` : data.name, matCost: Number(data.matCost || 0), active: true }); }
export async function closeAppointment(id: string, data: { notes?: string; services?: Array<{ code?: string; name: string; price: number; matCost?: number }>; serviceName?: string; servicePrice?: number; matCost?: number; discount?: number; paymentStatus?: string; diagnosis?: string; toothNumber?: string; service?: string }): Promise<any> { return apiRequest(`/api/appointments/${id}/close`, { method: 'POST', body: JSON.stringify(data) }); }
export async function depositPatient(patientId: string, amount: number): Promise<any> { return apiRequest(`/api/patients/${patientId}/deposit`, { method: 'POST', body: JSON.stringify({ amount }) }); }
export async function getPatientAudit(patientId: string): Promise<any[]> { return collection(await apiRequest(`/api/patients/${patientId}/audit`)); }
export async function getPatientOdontogramHistory(patientId: string): Promise<any[]> { return collection(await apiRequest(`/api/patients/${patientId}/odontogram-history`)); }
export interface RevenueBySourceRow { source: string; amountMinor: string; sales: number; }
export interface RevenueBySourceReport { from: string; to: string; rows: RevenueBySourceRow[]; totalMinor: string; totalSales: number; }
export async function getRevenueBySource(range?: { from?: string; to?: string }): Promise<RevenueBySourceReport> { const params = new URLSearchParams(); if (range?.from) params.set('from', range.from); if (range?.to) params.set('to', range.to); const qs = params.toString(); return apiRequest(`/api/finance/revenue-by-source${qs ? `?${qs}` : ''}`); }
export type PatientAssignmentRole = 'treating_doctor' | 'assistant' | 'coordinator';
export interface PatientAssignment { id: string; userId: string; role: PatientAssignmentRole; createdAt: string; name: string; spec: string | null; systemRole: string | null; }
export async function getPatientAssignments(patientId: string): Promise<PatientAssignment[]> { const res = await apiRequest(`/api/patients/${patientId}/assignments`); return (res as PatientAssignment[]) || []; }
export async function addPatientAssignment(patientId: string, userId: string, role: PatientAssignmentRole = 'treating_doctor'): Promise<PatientAssignment[]> { const res = await apiRequest(`/api/patients/${patientId}/assignments`, { method: 'POST', body: JSON.stringify({ userId, role }) }); return (res as PatientAssignment[]) || []; }
export async function removePatientAssignment(patientId: string, assignmentId: string): Promise<any> { return apiRequest(`/api/patients/${patientId}/assignments/${assignmentId}`, { method: 'DELETE' }); }
export async function markReminderSent(reminderKey: string, channel = 'whatsapp'): Promise<any> { return apiRequest('/api/crm/reminders/sent', { method: 'POST', body: JSON.stringify({ reminderKey, channel }) }); }
export async function getReminderSentKeys(): Promise<string[]> { const rows = collection<{ reminderKey: string }>(await apiRequest('/api/crm/reminders/sent')); return rows.map(r => r.reminderKey); }
export async function runClinicReminders(opts: { hoursWindow?: number; hoursMin?: number } = {}): Promise<any> { return apiRequest('/api/crm/reminders/run', { method: 'POST', body: JSON.stringify(opts) }); }
export async function getChairs(_clinicId?: string): Promise<import('../types').Chair[]> { return collection(await apiRequest('/api/crm/chairs')); }
export async function upsertChair(data: Partial<import('../types').Chair>): Promise<any> { return apiRequest('/api/crm/chairs', { method: 'POST', body: JSON.stringify(data) }); }
export async function deleteChair(id: string): Promise<any> { return apiRequest(`/api/crm/chairs/${id}`, { method: 'DELETE' }); }
export async function sendDocumentForSignature(id: string): Promise<any> { return apiRequest(`/api/files/documents/${id}/send-signature`, { method: 'POST', body: '{}' }); }
export async function signDocument(id: string, payload: { signatureData?: string; signedByName?: string; token?: string }): Promise<any> { return apiRequest(`/api/files/documents/${id}/sign`, { method: 'POST', body: JSON.stringify(payload) }); }
export async function updateTreatmentPlanStage(planId: string, stageId: string, data: { status?: string; cost?: number; title?: string; appointmentId?: string; invoiceId?: string }): Promise<any> { return apiRequest(`/api/crm/treatment-plans/${planId}/stages/${stageId}`, { method: 'PATCH', body: JSON.stringify(data) }); }
export async function deletePatient(id: string): Promise<any> { return apiRequest(`/api/patients/${id}`, { method: 'DELETE' }); }
export async function deleteAppointment(id: string): Promise<any> { return apiRequest(`/api/appointments/${id}`, { method: 'DELETE' }); }
export async function deleteReceipt(id: string): Promise<any> { return apiRequest(`/api/billing/invoices/${id}`, { method: 'DELETE' }); }
export async function upsertClinicStaff(clinicId: string, data: { email: string; password?: string; firstName?: string; lastName?: string; name?: string; phone?: string; role?: string; spec?: string; commissionPercent?: number; baseSalary?: number; payType?: string }): Promise<any> { return apiRequest(`/api/clinics/${clinicId}/staff`, { method: 'POST', body: JSON.stringify(data) }); }
export async function updateClinicStaff(clinicId: string, userId: string, data: { firstName?: string; lastName?: string; name?: string; phone?: string; role?: string; spec?: string; password?: string; commissionPercent?: number; baseSalary?: number; payType?: string }): Promise<any> { return apiRequest(`/api/clinics/${clinicId}/staff/${userId}`, { method: 'PATCH', body: JSON.stringify(data) }); }
export async function deleteClinicStaff(clinicId: string, userId: string): Promise<any> { return apiRequest(`/api/clinics/${clinicId}/staff/${userId}`, { method: 'DELETE' }); }
export async function deletePhoto(id: string): Promise<any> { return apiRequest(`/api/medical/images/${id}`, { method: 'DELETE' }); }
export async function deleteInventoryItem(id: string): Promise<any> { return apiRequest(`/api/inventory/${id}`, { method: 'DELETE' }); }
export async function deleteLabOrder(id: string): Promise<any> { return apiRequest(`/api/lab-orders/${id}`, { method: 'DELETE' }); }
export async function deleteExpense(id: string): Promise<any> { return apiRequest(`/api/crm/expenses/${id}`, { method: 'DELETE' }); }
export async function deleteSubscription(id: string): Promise<any> { return Promise.resolve({ ok: true }); }
export async function deleteBooking(id: string): Promise<any> { return apiRequest(`/api/crm/bookings/${id}`, { method: 'DELETE' }); }
export interface PublicClinicPayload { clinic: { id: string; name: string; city?: string; address?: string; phone?: string; logo?: string }; doctors: Array<{ id: string; name: string; spec?: string; avatar?: string }>; services: Array<{ id: string; name: string; price: number; category: string }>; settings: { workStart?: string; workEnd?: string; workDays?: number[]; bookingSlotMinutes?: number; currency?: string }; }
export async function getPublicClinic(clinicId: string): Promise<PublicClinicPayload> { const res = await fetch(`${API_URL}/api/public/clinic/${clinicId}`); if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || 'Клиника не найдена'); } const raw = await res.json(); return raw.data || raw; }
export async function getPublicSlots(clinicId: string, date: string, doctorId?: string): Promise<{ slots: string[]; workingDay: boolean }> { const q = new URLSearchParams({ date }); if (doctorId) q.set('doctorId', doctorId); const res = await fetch(`${API_URL}/api/public/clinic/${clinicId}/slots?${q}`); if (!res.ok) throw new Error('Не удалось загрузить слоты'); const raw = await res.json(); const data = raw.data || raw; return { slots: data.slots || [], workingDay: data.workingDay !== false }; }
export async function submitBooking(data: { clinicId: string; patientName: string; phone: string; email?: string; doctorId?: string; serviceName?: string; date: string; time: string; notes?: string }): Promise<any> { const res = await fetch(`${API_URL}/api/public/booking`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clinic_id: data.clinicId, patient_name: data.patientName, phone: data.phone, email: data.email, doctor_id: data.doctorId, service_name: data.serviceName, date: data.date, time: data.time, notes: data.notes }) }); const raw = await res.json().catch(() => ({})); if (!res.ok) throw new Error(raw.error || 'Ошибка при отправке'); return raw.data || raw; }
export async function getMedicalCard(patientId: string): Promise<MedicalCard> { const patient = await apiRequest(`/api/patients/${patientId}`); return { id: patient.id, patientId: patient.id, clinicId: patient.clinicId, ...(patient.medicalHistory || {}) }; }
export async function upsertMedicalCard(data: Partial<MedicalCard> & Record<string, unknown>): Promise<any> { const patientId = (data.patientId || data.patient_id) as string; if (!patientId) throw new Error('patientId обязателен для медицинской карты'); const { id, patientId: _pid, patient_id, clinicId, clinic_id, ...medicalHistory } = data as Record<string, unknown>; return apiRequest(`/api/patients/${patientId}`, { method: 'PATCH', body: JSON.stringify({ medicalHistory }) }); }
export async function getICD10(search?: string): Promise<ICD10Code[]> { const q = search ? `?q=${encodeURIComponent(search)}` : ''; return apiRequest(`/api/medical/icd10${q}`); }
function mapVisitFromBackend(raw: any): any { const t = (raw?.treatment && typeof raw.treatment === 'object') ? raw.treatment : {}; const patientName = raw.patientName || raw.patient_name || (raw.patient ? `${raw.patient.firstName || ''} ${raw.patient.lastName || ''}`.trim() : ''); return { ...raw, patient_id: raw.patientId, patient_name: patientName, patientName, doctor_id: raw.doctorId, doctor_name: raw.doctorName || raw.doctor_name || '', chief_complaint: raw.complaints, treatment_plan: t.plan || '', procedures_done: t.proceduresDone || '', prescriptions: t.prescriptions || '', next_visit_date: t.nextVisitDate || '', icd10_codes: t.icd10Codes || '', visit_date: raw.date }; }
export async function getVisits(clinicId: string, patientId: string): Promise<Visit[]> { const raw = patientId ? await apiRequest(`/api/medical/patients/${patientId}/visits`) : await apiRequest('/api/medical/visits'); return (Array.isArray(raw) ? raw : []).map(mapVisitFromBackend); }
export async function upsertVisit(data: Partial<Visit> & Record<string, unknown>): Promise<any> { const patientId = (data.patientId || data.patient_id) as string; const doctorId = (data.doctorId || data.doctor_id) as string; const body = { doctorId, diagnosis: data.diagnosis ?? null, complaints: data.chief_complaint ?? data.complaints ?? null, anamnesis: data.anamnesis ?? null, notes: data.notes ?? null, treatment: { plan: data.treatment_plan ?? undefined, proceduresDone: data.procedures_done ?? undefined, prescriptions: data.prescriptions ?? undefined, nextVisitDate: data.next_visit_date ?? undefined, icd10Codes: data.icd10_codes ?? undefined } }; if (data.id) return apiRequest(`/api/medical/visits/${data.id}`, { method: 'PATCH', body: JSON.stringify(body) }); if (!patientId || !doctorId) throw new Error('Пациент и врач обязательны для визита'); return apiRequest('/api/medical/visits', { method: 'POST', body: JSON.stringify({ ...body, patientId }) }); }
function decodeDocumentUrl(url: string | undefined): string { if (!url?.startsWith('data:text/plain')) return ''; try { return atob(url.split(',').slice(1).join(',')); } catch { return ''; } }
function mapDocument(raw: any): any { const patientName = raw.patientName || raw.patient_name || (raw.patient ? `${raw.patient.firstName || ''} ${raw.patient.lastName || ''}`.trim() : ''); return { ...raw, title: raw.title || raw.name || '', doc_type: raw.doc_type || raw.docType || raw.type, docType: raw.docType || raw.doc_type || raw.type, patient_id: raw.patientId || raw.patient_id, patientId: raw.patientId || raw.patient_id, patient_name: patientName, patientName, created_at: raw.createdAt || raw.created_at, createdAt: raw.createdAt || raw.created_at, content: raw.content || decodeDocumentUrl(raw.url) }; }
export async function getDocuments(clinicId: string, patientId: string): Promise<Document[]> { const qs = patientId ? `?patientId=${encodeURIComponent(patientId)}` : ''; const docs = await apiRequest(`/api/files${qs}`); return (Array.isArray(docs) ? docs : []).map(mapDocument); }
export async function upsertDocument(data: Partial<Document> & Record<string, unknown>): Promise<any> { return apiRequest('/api/files/documents', { method: 'POST', body: JSON.stringify({ id: data.id, patientId: data.patientId || data.patient_id, docType: data.doc_type || data.docType || data.type, title: data.title, content: data.content, status: data.status }) }); }
export async function deleteDocument(id: string): Promise<any> { return apiRequest(`/api/files/${id}`, { method: 'DELETE' }); }
function normalizeAuditLogRows(rows: any[]): AuditLogEntry[] {
  return rows.map((l: any) => ({
    ...l,
    userName: l.userName || l.user_name || l.userId || '',
    user_name: l.userName || l.user_name || l.userId || '',
    entityType: l.entityType || l.entity_type || l.entity || '',
    entity_type: l.entityType || l.entity_type || l.entity || '',
    entityId: l.entityId || l.entity_id || '',
    entity_id: l.entityId || l.entity_id || '',
    createdAt: l.createdAt || l.created_at,
    created_at: l.createdAt || l.created_at,
    details: typeof l.details === 'string' ? l.details : (l.details ? JSON.stringify(l.details) : ''),
    ipAddress: l.ipAddress || l.ip || '',
  }));
}

export async function getAuditLog(_clinicId?: string, limit: number = 100, page: number = 1): Promise<AuditLogEntry[]> {
  const rows = await apiRequest(`/api/audit?limit=${limit}&page=${Math.max(1, Math.floor(page))}`);
  return normalizeAuditLogRows(Array.isArray(rows) ? rows : []);
}

export async function getAuditLogPage(_clinicId?: string, limit: number = 100, page: number = 1): Promise<{
  logs: AuditLogEntry[];
  pagination: { page: number; limit: number; total: number; pages: number };
}> {
  const result = await apiRequest(`/api/audit?limit=${limit}&page=${Math.max(1, Math.floor(page))}&withPagination=true`);
  return {
    logs: normalizeAuditLogRows(Array.isArray(result?.logs) ? result.logs : []),
    pagination: {
      page: Number(result?.pagination?.page) || 1,
      limit: Number(result?.pagination?.limit) || limit,
      total: Number(result?.pagination?.total) || 0,
      pages: Number(result?.pagination?.pages) || 0,
    },
  };
}
export async function createBackup(clinicId: string): Promise<any> { return apiRequest('/api/audit/backup', { method: 'POST' }); }
export async function upsertTreatment(data: any): Promise<any> { return apiRequest('/api/medical/treatment-plan', { method: 'POST', body: JSON.stringify(data) }); }
export async function getTreatments(clinicId: string): Promise<any[]> { return Promise.resolve([]); }
export async function getWaitingList(clinicId: string): Promise<WaitingListItem[]> { return collection<WaitingListItem>(await apiRequest('/api/crm/waiting-list')); }
export async function upsertWaitingListItem(data: Partial<WaitingListItem>): Promise<any> { return apiRequest('/api/crm/waiting-list', { method: 'POST', body: JSON.stringify(data) }); }
export async function deleteWaitingListItem(id: string): Promise<any> { return apiRequest(`/api/crm/waiting-list/${id}`, { method: 'DELETE' }); }
function mapShopProduct(p: any) {
  const category = p.category || p.category_name || p.shopCategory?.name || 'Прочее';
  const rawRating = p.rating == null || p.rating === '' ? null : Number(p.rating);
  const rawReviewCount = Number(p.reviewCount ?? p.review_count ?? 0);
  return {
    ...p,
    category,
    category_id: p.categoryId || p.category || 'other',
    category_slug: p.category_slug || null,
    brand: p.brand || p.manufacturer || '',
    rating: rawRating !== null && Number.isFinite(rawRating) ? rawRating : null,
    stock: Number(p.stock) || 0,
    min_stock: Number(p.min_stock ?? p.minStock ?? 5),
    old_price: p.oldPrice || p.old_price || null,
    created_at: p.created_at || p.createdAt,
    image_url: p.image_url || p.imageUrl,
    images: Array.isArray(p.images) ? p.images : (p.imageUrl ? [p.imageUrl] : []),
    description: p.description || '',
    city: p.city || p.supplier_city || null,
    supplier_city: p.supplier_city || p.city || null,
    specs: p.specs || {},
    tags: Array.isArray(p.tags) ? p.tags : [],
    review_count: Number.isSafeInteger(rawReviewCount) && rawReviewCount >= 0 ? rawReviewCount : 0,
    unit: p.unit || 'шт',
    weight: p.weight || null,
    sku: p.sku || null,
    expiryDate: p.expiryDate || null,
    manufacturer: p.manufacturer || null,
    country: p.country || null,
  };
}
export async function getShopCategories(): Promise<any> { try { const raw = await apiRequest('/api/shop/categories'); return Array.isArray(raw) ? raw : (raw?.data ?? []); } catch { return []; } }
export async function getShopCategoryBySlug(slug: string): Promise<any> { try { return await apiRequest(`/api/shop/categories/${slug}`); } catch { return null; } }
export async function getShopBanners(): Promise<any> { try { const raw = await apiRequest('/api/shop/banners'); return Array.isArray(raw) ? raw : (raw?.data ?? []); } catch { return []; } }
export async function getShopPromotions(): Promise<any> { try { const raw = await apiRequest('/api/shop/promotions'); const rows = Array.isArray(raw) ? raw : (raw?.data ?? []); return Array.isArray(rows) ? rows : []; } catch { return []; } }
export async function getShopSpecTemplates(categoryId: string): Promise<any> { try { const raw = await apiRequest(`/api/shop/spec-templates?categoryId=${categoryId}`); return Array.isArray(raw) ? raw : (raw?.data ?? []); } catch { return []; } }
export async function getShopProducts(params: Record<string, string> = {}): Promise<any> { const q = new URLSearchParams(); if (!params.limit) q.set('limit', '200'); Object.entries(params).forEach(([k, v]) => { if (v) q.set(k, v); }); const raw = await apiRequest(`/api/shop/products?${q}`); const rows = Array.isArray(raw) ? raw : (raw?.data ?? []); return (Array.isArray(rows) ? rows : []).map(mapShopProduct); }
export async function getShopProduct(id: string): Promise<any> { try { const raw = await apiRequest(`/api/shop/products/${id}`); return raw?.data || raw; } catch { return null; } }
export async function getShopSuppliers(params: Record<string, string> = {}): Promise<any> {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => { if (value) q.set(key, value); });

  let raw: any;
  try {
    raw = await apiRequest(`/api/shop/suppliers?${q.toString()}`);
  } catch {
    // Keep the legacy endpoint as a compatibility fallback, but never invent facts
    // when either endpoint omits country, rating, website or delivery terms.
    raw = await apiRequest(`/api/suppliers?limit=50&${q.toString()}`);
  }

  const rows = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.data)
      ? raw.data
      : Array.isArray(raw?.items)
        ? raw.items
        : [];
  const optionalNumber = (value: unknown): number | null => {
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };

  return rows.map((supplier: any) => ({
    id: supplier.id,
    name: supplier.name,
    country: typeof supplier.country === 'string' && supplier.country.trim() ? supplier.country.trim() : undefined,
    city: supplier.city || String(supplier.legalAddress || '').split(',')[0].trim() || '',
    phone: typeof supplier.phone === 'string' && supplier.phone.trim() ? supplier.phone.trim() : undefined,
    email: typeof supplier.email === 'string' && supplier.email.trim() ? supplier.email.trim() : undefined,
    logo: typeof supplier.logo === 'string' && supplier.logo.trim() ? supplier.logo.trim() : undefined,
    description: typeof supplier.description === 'string' && supplier.description.trim() ? supplier.description.trim() : undefined,
    returnPolicy: typeof (supplier.return_policy ?? supplier.returnPolicy) === 'string'
      ? String(supplier.return_policy ?? supplier.returnPolicy).trim() || undefined
      : undefined,
    minOrderPrice: optionalNumber(supplier.min_order_price ?? supplier.minOrderPrice),
    rating: optionalNumber(supplier.rating),
    reviewCount: optionalNumber(supplier.review_count ?? supplier.reviewCount),
    deliveryDays: optionalNumber(supplier.delivery_days ?? supplier.deliveryDays),
    deliveryCost: optionalNumber(supplier.delivery_cost ?? supplier.deliveryCost),
    deliveryZones: (Array.isArray(supplier.delivery_zones)
      ? supplier.delivery_zones
      : Array.isArray(supplier.deliveryZones)
        ? supplier.deliveryZones
        : []).map((zone: any) => ({
          name: typeof zone?.name === 'string' ? zone.name : '',
          cities: Array.isArray(zone?.cities)
            ? zone.cities.filter((city: unknown): city is string => typeof city === 'string' && city.trim().length > 0)
            : [],
          cost: optionalNumber(zone?.cost),
          freeFrom: optionalNumber(zone?.free_from ?? zone?.freeFrom),
          estimatedDays: optionalNumber(zone?.estimated_days ?? zone?.estimatedDays),
        })).filter((zone: any) => zone.name.length > 0),
    status: supplier.status,
    productCount: supplier.product_count ?? supplier._count?.products ?? 0,
  }));
}
export async function createShopOrder(data: any): Promise<any> { return apiRequest('/api/shop/orders', { method: 'POST', body: JSON.stringify(data) }); }
export async function createPayment(payload: { amount?: number; amountMinor?: string; invoiceId?: string; domain?: string; refType?: string; refId?: string | null; meta?: Record<string, unknown>; provider?: string }): Promise<any> { return apiRequest('/api/payments', { method: 'POST', body: JSON.stringify(payload) }); }
export interface PartnerBranchSubscriptionInvoice {
  id: string;
  organizationId: string;
  ownerId: string;
  invoiceNumber: string;
  vertical: 'DIAGNOSTIC_3D' | 'MEDICAL_ANALYSIS' | 'DENTAL_LAB' | string;
  policyVersion: string;
  periodStart: string;
  periodEnd: string;
  activeBranchCount: number;
  billableBranchCount: number;
  unitPriceKzt: number;
  amountMinor: string;
  currency: string;
  status: 'issued' | 'payment_pending' | 'paid' | 'void' | string;
  issuedAt: string;
  paidAt?: string | null;
  paymentId?: string | null;
}
export async function getPartnerBranchSubscriptionInvoices(organizationId?: string, take = 50): Promise<PartnerBranchSubscriptionInvoice[]> {
  const safeTake = Number.isSafeInteger(take) && take > 0 ? Math.min(take, 100) : 50;
  const params = new URLSearchParams({ take: String(safeTake) });
  if (organizationId?.trim()) params.set('organizationId', organizationId.trim());
  return apiRequest(`/api/finance/partner-branch-billing/invoices?${params.toString()}`);
}
export async function issuePartnerBranchSubscriptionInvoice(input: {
  organizationId: string;
  periodStart: string;
  periodEnd: string;
}): Promise<PartnerBranchSubscriptionInvoice> {
  return apiRequest('/api/finance/partner-branch-billing/invoices', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
export async function getPayment(paymentId: string): Promise<any> { return apiRequest(`/api/payments/${paymentId}`); }
export async function confirmPayment(paymentId: string): Promise<any> { return apiRequest(`/api/payments/${paymentId}/confirm`, { method: 'POST', body: JSON.stringify({}) }); }
export async function getShopOrders(clinicId: string): Promise<any> { return collection(await apiRequest('/api/shop/orders')); }
export async function cancelShopOrder(orderId: string): Promise<any> { return apiRequest(`/api/shop/orders/${encodeURIComponent(orderId)}/cancel`, { method: 'PATCH', body: JSON.stringify({}) }); }
export async function createShopReview(data: any): Promise<any> { return apiRequest('/api/shop/reviews', { method: 'POST', body: JSON.stringify(data) }); }
export async function getShopReviews(productId: string): Promise<any> { try { const raw = await apiRequest(`/api/shop/products/${productId}/reviews`); return Array.isArray(raw) ? raw : (raw?.data ?? []); } catch { return []; } }
export async function toggleShopFavorite(data: any): Promise<any> { return apiRequest('/api/shop/favorites', { method: 'POST', body: JSON.stringify(data) }); }
export async function getShopFavorites(clinicId: string): Promise<any> { return apiRequest('/api/shop/favorites'); }
export async function getDeliveryZones(supplierId?: string, city?: string): Promise<any> {
  try {
    const q = new URLSearchParams();
    if (supplierId) q.set('supplierId', supplierId);
    if (city?.trim()) q.set('city', city.trim());
    const raw = await apiRequest(`/api/shop/delivery-zones${q.toString() ? `?${q.toString()}` : ''}`);
    return Array.isArray(raw) ? raw : (raw?.data ?? []);
  } catch {
    return [];
  }
}
export async function getShopRecommendations(params: Record<string, string> = {}): Promise<any> { try { const q = new URLSearchParams(); Object.entries(params).forEach(([k, v]) => { if (v) q.set(k, v); }); const raw = await apiRequest(`/api/shop/recommendations?${q}`); const rows = Array.isArray(raw) ? raw : (raw?.data ?? []); return Array.isArray(rows) ? rows.map(mapShopProduct) : []; } catch { return []; } }
export async function getDentCashWallet(): Promise<any> { return apiRequest('/api/dentcash/wallet'); }
export async function getDentCashTransactions(limit = 50): Promise<any> { return apiRequest(`/api/dentcash/transactions?limit=${limit}`); }
export async function quoteDentCash(body: { lines: Array<Record<string, unknown>>; spendTenge?: number }): Promise<any> { return apiRequest('/api/dentcash/quote', { method: 'POST', body: JSON.stringify(body) }); }
export const createManualTransaction = (data: { walletId: string; type: 'CREDIT' | 'DEBIT'; amount: number; description: string; refType?: string; refId?: string }) => apiRequest('/api/finance/transactions/manual', { method: 'POST', body: JSON.stringify(data) });
export async function getAcademyHub(): Promise<any> { return apiRequest('/api/school/hub'); }
export async function getSchoolCourses(params: Record<string, string> = {}): Promise<any> { const q = new URLSearchParams(); Object.entries(params).forEach(([k, v]) => { if (v) q.set(k, v); }); const qs = q.toString(); return collection(await apiRequest(`/api/school/courses${qs ? `?${qs}` : ''}`)); }
export async function getManagedSchoolCourses(): Promise<any> { return collection(await apiRequest('/api/school/courses/managed')); }
export async function getManagedSchoolEnrollments(): Promise<any> { return collection(await apiRequest('/api/school/enrollments/managed')); }
export async function updateManagedSchoolEnrollmentAccess(id: string, action: 'suspend' | 'restore', reason: string): Promise<any> {
  return apiRequest(`/api/school/enrollments/managed/${encodeURIComponent(id)}/access`, {
    method: 'PATCH',
    body: JSON.stringify({ action, reason }),
  });
}
export async function getManagedSchoolLecturers(): Promise<any> { return collection(await apiRequest('/api/school/lecturers/managed')); }
export async function removeManagedSchoolLecturer(id: string): Promise<any> { return apiRequest(`/api/school/lecturers/managed/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
export async function updateSchoolCoursePublication(id: string, publicationStatus: 'draft' | 'published' | 'archived'): Promise<any> {
  return apiRequest(`/api/school/courses/${id}/publication`, {
    method: 'PATCH',
    body: JSON.stringify({ publicationStatus }),
  });
}
export async function getSchoolCourse(id: string): Promise<any> { return apiRequest(`/api/school/courses/${id}`); }
export async function enrollCourse(data: any): Promise<any> { return apiRequest('/api/school/enrollments', { method: 'POST', body: JSON.stringify(data) }); }
export async function getEnrollments(userId: string): Promise<any> { return apiRequest('/api/school/enrollments'); }
export async function updateEnrollment(id: string, data: any): Promise<any> { return apiRequest(`/api/school/enrollments/${id}`, { method: 'PATCH', body: JSON.stringify(data) }); }
export async function getSchoolClinicalCases(category?: string): Promise<any> { const q = category ? `?category=${encodeURIComponent(category)}` : ''; return collection(await apiRequest(`/api/school/clinical-cases${q}`)); }
export async function getSchoolLibrary(params: Record<string, string> = {}): Promise<any> { const q = new URLSearchParams(); Object.entries(params).forEach(([k, v]) => { if (v) q.set(k, v); }); const qs = q.toString(); return collection(await apiRequest(`/api/school/library${qs ? `?${qs}` : ''}`)); }
export async function getSchoolLive(): Promise<any> { return collection(await apiRequest('/api/school/live')); }
export async function getSchoolWebinars(): Promise<any> { return collection(await apiRequest('/api/school/webinars')); }
export async function getSchoolOfficeCourses(): Promise<any> { return collection(await apiRequest('/api/school/office-courses')); }
export async function getSchoolTextbooks(): Promise<any> { return collection(await apiRequest('/api/school/textbooks')); }
export async function registerAcademyProduct(payload: { productId: string; format: 'webinar' | 'office' | 'live' | 'textbook' | 'course' }): Promise<any> { return apiRequest('/api/school/commerce/register', { method: 'POST', body: JSON.stringify(payload) }); }
export async function getSchoolCertificates(userId: string): Promise<any> { return collection(await apiRequest('/api/school/certificates')); }
export async function getSchoolCertificateVerification(verificationCode: string): Promise<any> {
  return apiRequest(`/api/school/certificates/verify/${encodeURIComponent(verificationCode)}`);
}
export async function getAcademies(): Promise<any> { return collection(await apiRequest('/api/academies')); }
export async function getLecturers(params: Record<string, string> = {}): Promise<any> { const q = new URLSearchParams(params).toString(); return collection(await apiRequest(`/api/lecturers${q ? `?${q}` : ''}`)); }
export async function reviewSchoolHomework(payload: { title?: string; notes?: string; category?: string; imageCount?: number }): Promise<any> { return apiRequest('/api/school/homework/review', { method: 'POST', body: JSON.stringify(payload) }); }
export async function getLessonExam(lessonId: string): Promise<any> { return apiRequest(`/api/school/lessons/${lessonId}/exam`); }
export async function submitLessonExam(lessonId: string, answers: Record<string, number>, courseId?: string): Promise<any> { return apiRequest(`/api/school/lessons/${lessonId}/exam/submit`, { method: 'POST', body: JSON.stringify({ answers, courseId }) }); }
export async function askSchoolTutor(payload: { message: string; courseId?: string; lessonId?: string; history?: Array<{ role: string; content: string }> }): Promise<any> { return apiRequest('/api/school/tutor', { method: 'POST', body: JSON.stringify(payload) }); }
export async function getTreatmentPlans(clinicId: string, params: { patientId?: string; status?: string } = {}): Promise<any[]> { const q = new URLSearchParams(); if (params.patientId) q.set('patientId', params.patientId); if (params.status) q.set('status', params.status); const qs = q.toString(); return apiRequest(`/api/crm/${clinicId}/treatment-plans${qs ? `?${qs}` : ''}`); }
export async function upsertTreatmentPlan(data: Record<string, unknown>): Promise<any> { return apiRequest('/api/crm/treatment-plans', { method: 'POST', body: JSON.stringify(data) }); }
export async function deleteTreatmentPlan(id: string): Promise<any> { return apiRequest(`/api/crm/treatment-plans/${id}`, { method: 'DELETE' }); }
export async function approveTreatmentPlan(planId: string, opts: { note?: string; publish?: boolean; validityDays?: number } = {}): Promise<any> { return apiRequest(`/api/crm/treatment-plans/${planId}/approve`, { method: 'POST', body: JSON.stringify(opts) }); }
export async function publishPlanRelease(releaseId: string): Promise<any> { return apiRequest(`/api/crm/plan-releases/${releaseId}/publish`, { method: 'POST' }); }
export async function withdrawPlanRelease(releaseId: string, reason?: string): Promise<any> { return apiRequest(`/api/crm/plan-releases/${releaseId}/withdraw`, { method: 'POST', body: JSON.stringify({ reason }) }); }
export async function getPlanReleases(planId: string): Promise<any[]> { return apiRequest(`/api/crm/treatment-plans/${planId}/releases`); }
export interface PatientPresentationBeat { id: string; say: string; saySimple?: string; [key: string]: unknown; }
export interface PatientPresentationAct { id: string; title: string; beats: PatientPresentationBeat[]; }
export interface PatientPresentationScript { version: 1; locale: 'ru' | 'kk' | 'en'; releaseId: string; personaName: string; acts: PatientPresentationAct[]; }
export interface PresentationValidationFailure { rule: string; detail: string; }
export interface PresentationValidationReport { beats: { beatId: string; accepted: boolean; failures: PresentationValidationFailure[] }[]; acceptedCount: number; rejectedCount: number; fellBackWholesale: boolean; }
export interface PatientPresentation { id: string; releaseId: string; clinicId: string; locale: 'ru' | 'kk' | 'en'; status: 'draft' | 'published'; script: PatientPresentationScript; generatorByBeat: Record<string, 'template' | 'llm' | 'doctor'>; validationReport: PresentationValidationReport | null; generatedByUserId: string | null; generatedAt: string | null; publishedByUserId: string | null; publishedAt: string | null; }
export async function generatePlanPresentation(releaseId: string, locale: 'ru' | 'kk' | 'en' = 'ru'): Promise<PatientPresentation> { return apiRequest(`/api/crm/plan-releases/${releaseId}/presentation/generate`, { method: 'POST', body: JSON.stringify({ locale }) }); }
export async function getPlanPresentation(releaseId: string, locale: 'ru' | 'kk' | 'en' = 'ru'): Promise<PatientPresentation | null> { try { return await apiRequest(`/api/crm/plan-releases/${releaseId}/presentation?locale=${locale}`); } catch (error: any) { if (error?.status === 404) return null; throw error; } }
export async function editPresentationBeat(presentationId: string, beatId: string, candidate: { say: string; saySimple?: string | null }): Promise<PatientPresentation> { return apiRequest(`/api/crm/presentations/${presentationId}/beats/${beatId}`, { method: 'PATCH', body: JSON.stringify(candidate) }); }
export async function publishPresentation(presentationId: string): Promise<PatientPresentation> { return apiRequest(`/api/crm/presentations/${presentationId}/publish`, { method: 'POST' }); }
export async function getMyPresentations(): Promise<any[]> { return apiRequest('/api/patient-portal/presentation'); }
export async function getPresentationVoice(releaseId: string, act: string, locale?: string): Promise<{ configured: boolean; lines: Array<{ beatId: string; audioUrl: string | null }> }> { const q = new URLSearchParams({ act }); if (locale) q.set('locale', locale); return apiRequest(`/api/patient-portal/presentation/${releaseId}/voice?${q.toString()}`); }
export async function getPortalAvailableSlots(date: string, doctorId?: string | null): Promise<{ date: string; workingDay: boolean; slots: string[] }> { const q = new URLSearchParams({ date }); if (doctorId) q.set('doctorId', doctorId); return apiRequest(`/api/patient-portal/available-slots?${q.toString()}`); }
export async function requestPortalAppointment(input: { date: string; time: string; doctorId?: string | null; serviceName?: string | null; notes?: string | null; releaseId?: string | null }): Promise<any> { return apiRequest('/api/patient-portal/appointments/request', { method: 'POST', body: JSON.stringify(input) }); }
export async function getPresentationScript(releaseId: string, locale?: string): Promise<any> { const qs = locale ? `?locale=${encodeURIComponent(locale)}` : ''; return apiRequest(`/api/patient-portal/presentation/${releaseId}${qs}`); }
export async function trackPresentationMilestone(releaseId: string, event: 'viewed' | 'finished'): Promise<void> { await apiRequest(`/api/patient-portal/presentation/${releaseId}/track`, { method: 'POST', body: JSON.stringify({ event }) }); }
export interface PresentationFunnelStage { stage: 'approved' | 'published' | 'viewed' | 'finished' | 'requested'; label: string; count: number; }
export async function getPresentationFunnel(): Promise<PresentationFunnelStage[]> { return apiRequest('/api/crm/presentation-funnel'); }
export async function getAiThreads(): Promise<any> { return apiRequest('/api/ai/threads'); }
export async function getActiveAiThread(): Promise<any | null> { return apiRequestOptional('/api/ai/threads/active'); }
export async function startNewAiThread(): Promise<any> { return apiRequest('/api/ai/threads/new', { method: 'POST', body: '{}' }); }
export async function deleteAiThread(threadId: string): Promise<any> { return apiRequest(`/api/ai/threads/${encodeURIComponent(threadId)}`, { method: 'DELETE' }); }
export async function getServiceAccess(clinicId: string): Promise<Record<string, boolean>> { return Promise.resolve({}); }
export async function setServiceAccess(clinicId: string, service: string, enabled: boolean): Promise<any> { return Promise.resolve({ ok: true }); }
export async function setServiceAccessBulk(clinicId: string, services: Record<string, boolean>): Promise<any> { return Promise.resolve({ ok: true }); }
export async function getPublicServiceAccess(clinicId: string): Promise<Record<string, boolean>> { return Promise.resolve({}); }
export interface NotificationInput { type: string; category?: string; clinicId?: string | null; userId?: string | null; title: string; message?: string | null; actionUrl?: string | null; }
export async function getNotifications(opts: { unread?: boolean; type?: string; limit?: number } = {}): Promise<any[]> { const q = new URLSearchParams(); if (opts.unread) q.set('unread', 'true'); if (opts.type) q.set('type', opts.type); if (opts.limit) q.set('limit', String(opts.limit)); const qs = q.toString(); return apiRequest(`/api/notifications${qs ? `?${qs}` : ''}`); }
export async function getUnreadCount(): Promise<number> { const data = await apiRequest('/api/notifications/unread-count'); return data.unread || data.count || 0; }
export async function getNotification(id: string): Promise<any> { return apiRequest(`/api/notifications/${encodeURIComponent(id)}`); }
export async function createNotification(input: NotificationInput): Promise<any> { return apiRequest('/api/notifications', { method: 'POST', body: JSON.stringify(input) }); }
export async function markNotificationRead(id: string): Promise<any> { return apiRequest(`/api/notifications/${id}/read`, { method: 'POST' }); }
export async function markAllNotificationsRead(): Promise<any> { return apiRequest('/api/notifications/read-all', { method: 'POST' }); }
export async function getNotificationPreferences(): Promise<Array<{ type: string; enabled: boolean }>> {
  const data = await apiRequestOptional('/api/notifications/preferences');
  return Array.isArray(data) ? data : [];
}
export async function updateNotificationPreference(type: string, enabled: boolean): Promise<any> { return apiRequest('/api/notifications/preferences', { method: 'PUT', body: JSON.stringify({ type, enabled }) }); }
export async function getNotificationTypes(): Promise<Record<string, string>> { const data = await apiRequest('/api/notifications/types'); return data || {}; }
export async function createShopCategory(data: any): Promise<any> { return apiRequest('/api/shop/categories', { method: 'POST', body: JSON.stringify(data) }); }
export async function deleteShopCategory(id: string): Promise<any> { return apiRequest(`/api/shop/categories/${id}`, { method: 'DELETE' }); }
export async function createShopSupplier(data: any): Promise<any> { return apiRequest('/api/shop/suppliers', { method: 'POST', body: JSON.stringify(data) }); }
export async function deleteShopSupplier(id: string): Promise<any> { return apiRequest(`/api/shop/suppliers/${id}`, { method: 'DELETE' }); }
export async function createShopProduct(data: any): Promise<any> { return apiRequest('/api/shop/products', { method: 'POST', body: JSON.stringify(data) }); }
export async function updateShopProduct(id: string, data: any): Promise<any> { return apiRequest(`/api/shop/products/${id}`, { method: 'PATCH', body: JSON.stringify(data) }); }
export async function deleteShopProduct(id: string): Promise<any> { return apiRequest(`/api/shop/products/${id}`, { method: 'DELETE' }); }
export async function adminGetProducts(params?: { search?: string; supplierId?: string; category?: string }): Promise<any> { const q = new URLSearchParams(); if (params?.search) q.set('search', params.search); if (params?.supplierId) q.set('supplierId', params.supplierId); if (params?.category) q.set('category', params.category); return apiRequest(`/api/shop/admin/products?${q}`); }
export async function adminUpdateProduct(id: string, data: any): Promise<any> { return apiRequest(`/api/shop/admin/products/${id}`, { method: 'PATCH', body: JSON.stringify(data) }); }
export async function adminCreateProduct(data: any): Promise<any> { return apiRequest('/api/shop/admin/products', { method: 'POST', body: JSON.stringify(data) }); }
export async function adminDeleteProduct(id: string): Promise<any> { return apiRequest(`/api/shop/admin/products/${id}`, { method: 'DELETE' }); }
export async function adminGetReviews(approved?: boolean): Promise<any> { const q = approved !== undefined ? `?approved=${approved}` : ''; return apiRequest(`/api/shop/admin/reviews${q}`); }
export async function adminUpdateReview(id: string, isApproved: boolean): Promise<any> { return apiRequest(`/api/shop/admin/reviews/${id}`, { method: 'PATCH', body: JSON.stringify({ isApproved }) }); }
export async function getShopAdminStats(): Promise<any> { return apiRequest('/api/shop/admin/stats'); }
export async function getShopDeliveryPreview(productIds: string, city?: string): Promise<any> { const params = new URLSearchParams({ ids: productIds }); if (city?.trim()) params.set('city', city.trim()); return apiRequest(`/api/shop/delivery-preview?${params.toString()}`); }
export async function getSupplierDeliveryZones(): Promise<any> { return apiRequest('/api/supplier/delivery-zones'); }
export async function createSupplierDeliveryZone(data: { name: string; cities?: string[]; cost?: number; freeFrom?: number; estimatedDays?: number }): Promise<any> { return apiRequest('/api/supplier/delivery-zones', { method: 'POST', body: JSON.stringify(data) }); }
export async function updateSupplierDeliveryZone(id: string, data: any): Promise<any> { return apiRequest(`/api/supplier/delivery-zones/${id}`, { method: 'PUT', body: JSON.stringify(data) }); }
export async function deleteSupplierDeliveryZone(id: string): Promise<any> { return apiRequest(`/api/supplier/delivery-zones/${id}`, { method: 'DELETE' }); }
export async function createSchoolCourse(data: any): Promise<any> { return apiRequest('/api/school/courses', { method: 'POST', body: JSON.stringify(data) }); }
export async function updateSchoolCourse(id: string, data: any): Promise<any> { return apiRequest(`/api/school/courses/${id}`, { method: 'PUT', body: JSON.stringify(data) }); }
export async function deleteSchoolCourse(id: string): Promise<any> { return apiRequest(`/api/school/courses/${id}`, { method: 'DELETE' }); }
export async function createSchoolClinicalCase(data: any): Promise<any> { return apiRequest('/api/school/clinical-cases', { method: 'POST', body: JSON.stringify(data) }); }
export async function updateSchoolClinicalCase(id: string, data: any): Promise<any> { return apiRequest(`/api/school/clinical-cases/${id}`, { method: 'PUT', body: JSON.stringify(data) }); }
export async function deleteSchoolClinicalCase(id: string): Promise<any> { return apiRequest(`/api/school/clinical-cases/${id}`, { method: 'DELETE' }); }
export async function createSchoolLibraryItem(data: any): Promise<any> { return apiRequest('/api/school/library', { method: 'POST', body: JSON.stringify(data) }); }
export async function updateSchoolLibraryItem(id: string, data: any): Promise<any> { return apiRequest(`/api/school/library/${id}`, { method: 'PUT', body: JSON.stringify(data) }); }
export async function deleteSchoolLibraryItem(id: string): Promise<any> { return apiRequest(`/api/school/library/${id}`, { method: 'DELETE' }); }
export async function getMyProfile(): Promise<any> { return apiRequest('/api/profile'); }
export async function getPublicProfile(identifier: string): Promise<any> { return apiRequest(`/api/profile/${encodeURIComponent(identifier)}`); }
export async function updateMyProfile(data: any): Promise<any> { return apiRequest('/api/profile', { method: 'PUT', body: JSON.stringify(data) }); }
export async function addSkill(data: any): Promise<any> { return apiRequest('/api/profile/skills', { method: 'POST', body: JSON.stringify(data) }); }
export async function deleteSkill(id: string): Promise<any> { return apiRequest(`/api/profile/skills/${id}`, { method: 'DELETE' }); }
export async function addCertificate(data: any): Promise<any> { return apiRequest('/api/profile/certificates', { method: 'POST', body: JSON.stringify(data) }); }
export async function deleteCertificate(id: string): Promise<any> { return apiRequest(`/api/profile/certificates/${id}`, { method: 'DELETE' }); }
export async function addAchievement(data: any): Promise<any> { return apiRequest('/api/profile/achievements', { method: 'POST', body: JSON.stringify(data) }); }
export async function deleteAchievement(id: string): Promise<any> { return apiRequest(`/api/profile/achievements/${id}`, { method: 'DELETE' }); }
export async function addPortfolioItem(data: any): Promise<any> { return apiRequest('/api/profile/portfolio', { method: 'POST', body: JSON.stringify(data) }); }
export async function deletePortfolioItem(id: string): Promise<any> { return apiRequest(`/api/profile/portfolio/${id}`, { method: 'DELETE' }); }
export async function addCase(data: any): Promise<any> { return apiRequest('/api/profile/cases', { method: 'POST', body: JSON.stringify(data) }); }
export async function deleteCase(id: string): Promise<any> { return apiRequest(`/api/profile/cases/${id}`, { method: 'DELETE' }); }
export async function registerAsSupplier(data: { name: string; kind?: string; bin?: string; legalAddress?: string; contactPerson?: string; phone?: string; email?: string }): Promise<any> { return apiRequest('/api/suppliers/register', { method: 'POST', body: JSON.stringify(data) }); }
export async function addSupplierMember(supplierId: string, body: { email?: string; userId?: string; role?: string }): Promise<any> { return apiRequest(`/api/suppliers/${supplierId}/members`, { method: 'POST', body: JSON.stringify(body) }); }
const OPS_KEY_SESSION = 'dv_ops_key';
function getOpsKey(): string { try { return sessionStorage.getItem(OPS_KEY_SESSION) || ''; } catch { return ''; } }
async function biRequest(path: string, options: RequestInit = {}): Promise<any> { const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(options.headers as Record<string, string>) }; if (_accessToken) headers['Authorization'] = `Bearer ${_accessToken}`; let res = await fetch(`${API_URL}${path}`, { ...options, headers }); if (res.status === 401 && _refreshToken) { try { const newToken = await refreshAccessToken(); headers['Authorization'] = `Bearer ${newToken}`; res = await fetch(`${API_URL}${path}`, { ...options, headers }); } catch { } } const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`); if (data && typeof data === 'object' && 'ok' in data && data.data !== undefined) return data.data; return data; }
async function opsRequest(path: string, options: RequestInit = {}): Promise<any> { const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(options.headers as Record<string, string>) }; const opsKey = getOpsKey(); if (opsKey) headers['X-Platform-Ops-Key'] = opsKey; if (_accessToken) headers['Authorization'] = `Bearer ${_accessToken}`; let res = await fetch(`${API_URL}${path}`, { ...options, headers }); if (res.status === 401 && _refreshToken) { try { const newToken = await refreshAccessToken(); headers['Authorization'] = `Bearer ${newToken}`; res = await fetch(`${API_URL}${path}`, { ...options, headers }); } catch { } } const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`); if (data && typeof data === 'object' && 'ok' in data && data.data !== undefined) return data.data; return data; }
export async function opsListSuppliers(params: { status?: string; search?: string; page?: number; limit?: number } = {}): Promise<any> { const q = new URLSearchParams(); if (params.status) q.set('status', params.status); if (params.search) q.set('search', params.search); if (params.page) q.set('page', String(params.page)); if (params.limit) q.set('limit', String(params.limit)); const qs = q.toString(); return opsRequest(`/api/ops/suppliers${qs ? `?${qs}` : ''}`); }
export async function opsGetSupplier(id: string): Promise<any> { return opsRequest(`/api/ops/suppliers/${id}`); }
export async function opsSetSupplierDocumentVerified(supplierId: string, documentId: string, verified: boolean): Promise<any> { return opsRequest(`/api/ops/suppliers/${supplierId}/documents/${documentId}/verification`, { method: 'PATCH', body: JSON.stringify({ verified }) }); }
export async function opsSetSupplierStatus(id: string, status: string): Promise<any> { return opsRequest(`/api/ops/suppliers/${id}/status`, { method: 'POST', body: JSON.stringify({ status: serializeSupplierOpsStatus(status) }) }); }
export async function opsAddSupplierMember(id: string, body: { email?: string; userId?: string; role?: string }): Promise<any> { return opsRequest(`/api/ops/suppliers/${id}/members`, { method: 'POST', body: JSON.stringify(body) }); }
export async function opsOverview(): Promise<any> { return opsRequest('/api/ops/overview'); }
export async function opsListClinics(): Promise<any> { return opsRequest('/api/ops/clinics'); }
export async function opsClinicPlan(id: string, plan: string): Promise<any> { return opsRequest(`/api/ops/clinics/${id}/plan`, { method: 'POST', body: JSON.stringify({ plan }) }); }
export async function opsClinicExtend(id: string, months = 1): Promise<any> { return opsRequest(`/api/ops/clinics/${id}/extend`, { method: 'POST', body: JSON.stringify({ months }) }); }
export async function opsClinicSuspend(id: string): Promise<any> { return opsRequest(`/api/ops/clinics/${id}/suspend`, { method: 'POST' }); }
export async function opsClinicActivate(id: string): Promise<any> { return opsRequest(`/api/ops/clinics/${id}/activate`, { method: 'POST' }); }
export async function opsSchool(): Promise<any> { return opsRequest('/api/ops/school'); }
export async function opsLecturerLevel(id: string, level: string): Promise<any> { return opsRequest(`/api/ops/lecturers/${id}/level`, { method: 'POST', body: JSON.stringify({ level }) }); }
export async function opsAutoAdvanceSuppliers(verify = false): Promise<any> { return opsRequest('/api/ops/automations/advance-supplier-reviews', { method: 'POST', body: JSON.stringify({ verify, verifyReviewed: verify }) }); }
export async function opsAutoVerifyLecturers(): Promise<any> { return opsRequest('/api/ops/automations/verify-new-lecturers', { method: 'POST', body: JSON.stringify({}) }); }
export async function opsAutoExtendClinics(months = 1, daysAhead = 14): Promise<any> { return opsRequest('/api/ops/automations/extend-expiring-clinics', { method: 'POST', body: JSON.stringify({ months, daysAhead }) }); }
export async function biDashboard(): Promise<any> { return biRequest('/api/bi/dashboard'); }
export async function biMRR(): Promise<any> { return biRequest('/api/bi/mrr'); }
export async function biChurn(months = 1): Promise<any> { return biRequest(`/api/bi/churn?months=${months}`); }
export async function biLTV(): Promise<any> { return biRequest('/api/bi/ltv'); }
export async function biCAC(): Promise<any> { return biRequest('/api/bi/cac'); }
export async function biUnitEconomics(): Promise<any> { return biRequest('/api/bi/unit-economics'); }
export interface IinCoverage { patients: { total: number; withIin: number; waived: number; missing: number }; coveragePercent: number; clinics: { total: number; complete: number }; }
export async function biIinCoverage(): Promise<IinCoverage> { return biRequest('/api/bi/iin-coverage'); }
export async function biCashFlow(): Promise<any> { return biRequest('/api/bi/cashflow'); }
export async function biScenarios(): Promise<any> { return biRequest('/api/bi/scenarios'); }
export async function biPartnerROI(): Promise<any> { return biRequest('/api/bi/partner-roi'); }
export async function biClinic(clinicId?: string): Promise<any> { return biRequest(clinicId ? `/api/bi/clinic/${clinicId}` : '/api/bi/clinic'); }
export async function biNetwork(): Promise<any> { return biRequest('/api/bi/network'); }
export async function biCfoChat(question: string): Promise<{ reply: string }> { return biRequest('/api/bi/cfo/chat', { method: 'POST', body: JSON.stringify({ question }) }); }
export interface AIChatResponse { reply: string; skill: string; source?: string; data?: Record<string, unknown>; recommendations?: Array<Record<string, unknown>>; actions: Array<{ type: string; label: string; confidence: number; params?: Record<string, unknown>; requiresConfirmation?: boolean }>; suggestions: string[]; proactive: Array<{ type: string; category: string; text: string; priority: number; action?: { type: string } }>; conversationContext: { turnCount: number; entities: Record<string, unknown> }; sessionId?: string; messageId?: string; learnedHint?: string; learnedLabels?: string[]; activePersona?: string; activePersonaLabel?: string; aiRequestsLeft?: number; }
export function getAiSessionId(userId?: string | null, clinicId?: string | null): string { const key = aiSessionStorageKey(userId, clinicId); try { const existing = localStorage.getItem(key); if (existing && existing.length >= 8) return existing; } catch { } const id = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `sess_${Date.now()}_${Math.random().toString(36).slice(2)}`; try { localStorage.setItem(key, id); } catch { } return id; }
export function aiSessionStorageKey(userId?: string | null, clinicId?: string | null): string { return `dv_ai_session_${userId || 'guest'}_${clinicId || 'none'}`; }
export function rememberAiSessionId(sessionId: string, options: { userId?: string | null; workspaceId?: string | null; clinicId?: string | null } = {}): void {
  if (!sessionId || sessionId.length < 8) return;
  const userId = options.userId || 'guest';
  const keys = new Set<string>();
  if (options.workspaceId) {
    keys.add(`dv_ai_workspace_session_v1_${userId}_${options.workspaceId}`);
    keys.add(aiSessionStorageKey(userId, options.workspaceId));
  }
  if (options.clinicId) keys.add(aiSessionStorageKey(userId, options.clinicId));
  try {
    for (const key of keys) localStorage.setItem(key, sessionId);
  } catch { /* browser storage may be unavailable */ }
}
export function aiThreadStorageKey(userId?: string | null, clinicId?: string | null): string { return `dv_ai_thread_${userId || 'guest'}_${clinicId || 'none'}`; }
export function clearAiSessionId(userId?: string | null, clinicId?: string | null): void { try { localStorage.removeItem(aiSessionStorageKey(userId, clinicId)); } catch { } try { localStorage.removeItem(`dv_ai_session_${userId || 'guest'}`); } catch { } }
export async function aiChat(message: string, history: Array<{ role: string; content: string }> = [], opts?: { sessionId?: string; userId?: string | null; clinicId?: string | null; pathname?: string | null; focusType?: string | null; focusId?: string | null }): Promise<AIChatResponse> {
  const context = getActiveWorkspaceContext();
  const sessionId = opts?.sessionId || getAiSessionId(opts?.userId, context?.workspaceId || opts?.clinicId);
  const res = await apiRequest('/api/ai/query', { method: 'POST', body: JSON.stringify({
    text: message, message, history: history.slice(-20), sessionId, timezone: clientTimezoneHeader(),
    pathname: opts?.pathname || (typeof window !== 'undefined' ? window.location.pathname : undefined),
    focusType: opts?.focusType || undefined, focusId: opts?.focusId || undefined,
    workflowKey: context?.workflow.key || undefined, workflowStep: context?.workflow.step || undefined,
    queueKey: context?.queue.key || undefined, workspaceContext: context || undefined,
  }) });
  const reply = res?.reply || res?.message || '';
  const skill = res?.skill || res?.intent || 'general';
  const actionsRaw = Array.isArray(res?.actions) ? res.actions : res?.action ? [{ type: res.action.type, label: res.action.type || res.action.label, params: res.action.payload || res.action.params, confidence: 1, requiresConfirmation: !!res.needsConfirmation }] : [];
  if (res?.sessionId) { try { localStorage.setItem(aiSessionStorageKey(opts?.userId, context?.workspaceId || opts?.clinicId), res.sessionId); } catch {} }
  return { reply, skill, source: res?.source || 'ai', data: res?.data, recommendations: res?.recommendations,
    actions: actionsRaw.map((a: any) => ({ type: a.type || a.action, label: a.label || a.type || a.action, confidence: a.confidence ?? 1, params: a.params || {}, requiresConfirmation: a.requiresConfirmation })),
    suggestions: Array.isArray(res?.suggestions) ? res.suggestions : [], proactive: Array.isArray(res?.proactive) ? res.proactive : [],
    conversationContext: res?.conversationContext || { turnCount: 0, entities: {} }, sessionId: res?.sessionId || sessionId,
    messageId: res?.messageId, learnedHint: res?.learnedHint, learnedLabels: Array.isArray(res?.learnedLabels) ? res.learnedLabels : [],
    activePersona: res?.activePersona, activePersonaLabel: res?.activePersonaLabel, aiRequestsLeft: typeof res?.aiRequestsLeft === 'number' ? res.aiRequestsLeft : undefined } as AIChatResponse;
}

export async function aiChatStream(message: string, history: Array<{ role: string; content: string }> = [], onChunk: (partial: string, done: boolean) => void, opts?: { sessionId?: string; userId?: string | null; clinicId?: string | null; pathname?: string | null; focusType?: string | null; focusId?: string | null }): Promise<AIChatResponse> { try { const streamed = await aiChatSSE(message, history, onChunk, opts); if (streamed) return streamed; } catch { } const full = await aiChat(message, history, opts); const text = full.reply || ''; if (!text) { onChunk('', true); return full; } const chunkSize = Math.max(2, Math.ceil(text.length / 40)); let i = 0; await new Promise<void>((resolve) => { const tick = () => { i = Math.min(text.length, i + chunkSize); onChunk(text.slice(0, i), i >= text.length); if (i >= text.length) resolve(); else setTimeout(tick, 16); }; tick(); }); return full; }
async function aiChatSSE(message: string, history: Array<{ role: string; content: string }>, onChunk: (partial: string, done: boolean) => void, opts?: { sessionId?: string; userId?: string | null; clinicId?: string | null; pathname?: string | null; focusType?: string | null; focusId?: string | null }): Promise<AIChatResponse | null> { const context = getActiveWorkspaceContext(); const headers: Record<string, string> = { 'Content-Type': 'application/json' }; if (context) { headers['X-DentVision-Workspace-Id'] = context.workspaceId; headers['X-DentVision-Role'] = context.roleKey; if (context.organizationId) headers['X-DentVision-Organization-Id'] = context.organizationId; if (context.branchId) headers['X-DentVision-Branch-Id'] = context.branchId; if (context.workflow.key !== 'workspace') headers['X-DentVision-Workflow'] = context.workflow.key; } if (_accessToken) headers.Authorization = `Bearer ${_accessToken}`; else { try { const guestData = localStorage.getItem('dv_guest'); if (guestData) { const { guestToken } = JSON.parse(guestData); if (guestToken) headers.Authorization = `Bearer ${guestToken}`; } } catch { } } const tz = clientTimezoneHeader(); if (tz) headers['X-Client-Timezone'] = tz; const sessionId = opts?.sessionId || getAiSessionId(opts?.userId, context?.workspaceId || opts?.clinicId); const res = await fetch(`${API_URL}/api/ai/query/stream`, { method: 'POST', headers, body: JSON.stringify({ text: message, message, history: history.slice(-20), sessionId, timezone: tz, pathname: opts?.pathname || (typeof window !== 'undefined' ? window.location.pathname : undefined), focusType: opts?.focusType || undefined, focusId: opts?.focusId || undefined, workflowKey: context?.workflow.key || undefined, workflowStep: context?.workflow.step || undefined, workspaceContext: context || undefined }) }); if (!res.ok || !res.body) return null; const reader = res.body.getReader(); const decoder = new TextDecoder(); let buffer = ''; let partial = ''; let donePayload: any = null; while (true) { const { value, done } = await reader.read(); if (done) break; buffer += decoder.decode(value, { stream: true }); const parts = buffer.split('\n\n'); buffer = parts.pop() || ''; for (const part of parts) { const line = part.split('\n').find((l) => l.startsWith('data: ')); if (!line) continue; try { const evt = JSON.parse(line.slice(6)); if (evt.type === 'token' && evt.text) { partial += evt.text; onChunk(partial, false); } else if (evt.type === 'done') { donePayload = evt; partial = evt.reply || partial; onChunk(partial, true); } else if (evt.type === 'error') throw new Error(evt.error || 'SSE error'); } catch (e) { if (e instanceof SyntaxError) continue; throw e; } } } if (!donePayload) { onChunk(partial, true); return { reply: partial, skill: 'general', source: 'ai', actions: [], suggestions: [], proactive: [], conversationContext: { turnCount: 0, entities: {} } }; } return { reply: donePayload.reply || partial, skill: donePayload.skill || 'general', source: donePayload.source || 'ai', data: donePayload.data, recommendations: donePayload.recommendations, actions: Array.isArray(donePayload.actions) ? donePayload.actions : [], suggestions: Array.isArray(donePayload.suggestions) ? donePayload.suggestions : [], proactive: Array.isArray(donePayload.proactive) ? donePayload.proactive : [], conversationContext: donePayload.conversationContext || { turnCount: 0, entities: {} }, sessionId: donePayload.sessionId || sessionId, messageId: donePayload.messageId, learnedHint: donePayload.learnedHint, learnedLabels: Array.isArray(donePayload.learnedLabels) ? donePayload.learnedLabels : [], activePersona: donePayload.activePersona, activePersonaLabel: donePayload.activePersonaLabel, aiRequestsLeft: typeof donePayload.aiRequestsLeft === 'number' ? donePayload.aiRequestsLeft : undefined };
}
export async function aiFeedback(payload: { rating: 'up' | 'down'; messageId?: string; sessionId?: string; assistantText?: string; userText?: string; intent?: string }): Promise<{ messageId?: string; rating: string; message?: string }> { return apiRequest('/api/ai/feedback', { method: 'POST', body: JSON.stringify(payload) }); }
export async function getAiMemory(): Promise<{ items: Array<{ key: string; label: string; value: string; source: string }> }> { return apiRequest('/api/ai/memory'); }
export async function deleteAiMemory(key: string): Promise<{ removed: boolean }> { return apiRequest(`/api/ai/memory/${encodeURIComponent(key)}`, { method: 'DELETE' }); }
export async function clearAiMemory(): Promise<{ cleared: boolean }> { return apiRequest('/api/ai/memory', { method: 'DELETE' }); }
export async function aiProactive(options: RequestInit = {}): Promise<{ alerts: Array<{ type: string; category: string; text: string; priority: number; action?: { type: string } }> }> { const res = await apiRequestOptional('/api/ai/proactive', options); const raw = res?.alerts || res?.data?.alerts || []; return { alerts: raw.map((a: any) => ({ type: normalizeAlertTone(a.type), category: a.category || a.type || 'general', text: a.text || a.message || '', priority: typeof a.priority === 'number' ? a.priority : a.priority === 'high' ? 2 : a.priority === 'medium' ? 1 : 0, action: a.action ? { type: a.action.type } : undefined })) }; }
export interface AiInsight { id: string; severity: 'info' | 'attention' | 'urgent'; title: string; evidence: Array<{ sourceType: string; sourceId: string; label: string }>; actions: Array<{ label: string; tool: string; params: Record<string, unknown>; requiresApproval: boolean }>; }
export async function getAiInsights(entityType: string, entityId: string): Promise<AiInsight[]> { if (!entityId) return []; const res = await apiRequest(`/api/ai/insights?entityType=${encodeURIComponent(entityType)}&entityId=${encodeURIComponent(entityId)}`); if (Array.isArray(res)) return res; const raw = res?.data || res?.insights || []; return Array.isArray(raw) ? raw : []; }
export async function dismissAiInsight(id: string): Promise<{ dismissed: boolean }> { const res = await apiRequest(`/api/ai/insights/${encodeURIComponent(id)}/dismiss`, { method: 'POST' }); return { dismissed: !!(res?.data?.dismissed ?? res?.dismissed) }; }
export interface AiApproval { id: string; clinicId: string | null; requestedByUserId: string; surface: string; agentId: string | null; tool: string; params: Record<string, unknown>; summary: string; requiredPermission: string | null; riskLevel: string; status: 'pending' | 'approved' | 'rejected' | 'expired' | 'failed' | string; decidedByUserId: string | null; decidedAt: string | null; decisionNote: string | null; resultActivityId: string | null; expiresAt: string | null; createdAt: string; }
export async function listAiApprovals(status?: string): Promise<AiApproval[]> { const qs = status ? `?status=${encodeURIComponent(status)}` : ''; const res = await apiRequest(`/api/ai/approvals${qs}`); const raw = res?.data ?? res; return Array.isArray(raw) ? raw : []; }
export async function approveAiApproval(id: string, note?: string): Promise<any> { return apiRequest(`/api/ai/approvals/${encodeURIComponent(id)}/approve`, { method: 'POST', body: JSON.stringify({ note: note || undefined }) }); }
export async function rejectAiApproval(id: string, note?: string): Promise<any> { return apiRequest(`/api/ai/approvals/${encodeURIComponent(id)}/reject`, { method: 'POST', body: JSON.stringify({ note: note || undefined }) }); }
export async function transcribeDictation(blob: Blob, language = 'ru'): Promise<string> { const form = new FormData(); form.append('audio', blob, 'dictation.webm'); form.append('language', language); const headers: Record<string, string> = {}; if (_accessToken) headers.Authorization = `Bearer ${_accessToken}`; const csrf = document.cookie.match(/(?:^|;\s*)dv_csrf=([^;]*)/); if (csrf) headers['x-csrf-token'] = csrf[1]; const res = await fetch(`${API_URL}/api/ai/transcribe`, { method: 'POST', headers, body: form, credentials: 'include' }); const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(data?.error || 'Не удалось распознать речь'); return String(data?.data?.text || ''); }
export async function aiAction(action: string, params: Record<string, unknown> = {}): Promise<any> { return apiRequest('/api/ai/action', { method: 'POST', body: JSON.stringify({ action, params, confirmationRequired: false }) }); }
export async function aiDigitalTwin(): Promise<any> { return apiRequest('/api/ai/digital-twin'); }
export async function aiBriefing(): Promise<AIChatResponse> { const tz = clientTimezoneHeader(); const qs = tz ? `?timezone=${encodeURIComponent(tz)}` : ''; const res = await apiRequestOptional(`/api/ai/briefing${qs}`); const data = res?.data || res || {}; return { reply: data.reply || data.message || '', skill: data.skill || data.intent || 'practice', suggestions: Array.isArray(data.suggestions) ? data.suggestions : [], actions: data.action ? [{ type: data.action.type, label: data.action.type, params: data.action.payload || {}, confidence: 1, requiresConfirmation: false }] : [], proactive: [], conversationContext: { turnCount: 0, entities: {} } }; }
export async function getJobs(params: Record<string, string> = {}): Promise<any[]> { const q = new URLSearchParams(); Object.entries(params).forEach(([k, v]) => { if (v) q.set(k, v); }); return apiRequest(`/api/jobs?${q}`); }
export async function createJob(data: any): Promise<any> { return apiRequest('/api/jobs', { method: 'POST', body: JSON.stringify(data) }); }
export async function createEmployerVacancy(data: any): Promise<any> { return apiRequest('/api/jobs/employer/vacancies', { method: 'POST', body: JSON.stringify(data) }); }
export async function updateEmployerVacancy(id: string, data: { title?: string; city?: string; salary?: string; employmentType?: string; description?: string; tags?: string[]; status?: 'open' | 'closed' }): Promise<any> {
  return apiRequest(`/api/jobs/employer/vacancies/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) });
}
export async function getEmployerStatus(): Promise<{ organizationType: string; organizationName: string; verificationStatus: string; canPublish: boolean }> { return apiRequest('/api/jobs/employer/status'); }
export interface JobInvitationCreateInput { resumeId: string; vacancyId?: string; message?: string; expiresAt?: string }
export async function createEmployerInvitation(data: JobInvitationCreateInput): Promise<any> {
  return apiRequest('/api/jobs/employer/invitations', { method: 'POST', body: JSON.stringify(data) });
}
export async function getMyJobInvitations(): Promise<any[]> { return apiRequest('/api/jobs/me/invitations'); }
export async function respondToJobInvitation(id: string, response: 'accepted' | 'declined'): Promise<any> {
  return apiRequest(`/api/jobs/me/invitations/${encodeURIComponent(id)}/respond`, { method: 'PATCH', body: JSON.stringify({ response }) });
}
export interface JobInterviewCreateInput {
  scheduledAt: string; durationMinutes?: number; timezone?: string;
  mode: 'online' | 'in_person' | 'phone'; meetingUrl?: string; location?: string; agenda?: string;
}
export async function createEmployerInterview(applicationId: string, data: JobInterviewCreateInput): Promise<any> {
  return apiRequest(`/api/jobs/employer/applications/${encodeURIComponent(applicationId)}/interviews`, { method: 'POST', body: JSON.stringify(data) });
}
export async function getMyJobInterviews(): Promise<any[]> { return apiRequest('/api/jobs/me/interviews'); }
export async function respondToJobInterview(id: string, response: 'confirmed' | 'declined' | 'reschedule_requested'): Promise<any> {
  return apiRequest(`/api/jobs/me/interviews/${encodeURIComponent(id)}/respond`, { method: 'PATCH', body: JSON.stringify({ response }) });
}
export interface JobOfferCreateInput {
  title: string; salary?: string; currency?: string; employmentType: string;
  startAt?: string; expiresAt: string; terms?: Record<string, unknown>;
}
export async function createEmployerJobOffer(applicationId: string, data: JobOfferCreateInput): Promise<any> {
  return apiRequest(`/api/jobs/employer/applications/${encodeURIComponent(applicationId)}/offers`, { method: 'POST', body: JSON.stringify(data) });
}
export async function getMyJobOffers(): Promise<any[]> { return apiRequest('/api/jobs/me/offers'); }
export async function respondToJobOffer(id: string, response: 'accepted' | 'declined', message?: string): Promise<any> {
  return apiRequest(`/api/jobs/me/offers/${encodeURIComponent(id)}/respond`, { method: 'PATCH', body: JSON.stringify({ response, message }) });
}
export async function getEmployerVacancies(): Promise<any[]> { const data = await apiRequest('/api/jobs/employer/vacancies'); return Array.isArray(data) ? data : []; }
export async function getEmployerResumes(): Promise<any[]> { const data = await apiRequest('/api/jobs/employer/resumes'); return Array.isArray(data) ? data : []; }
export async function getEmployerVacancyApplications(id: string): Promise<any[]> { const data = await apiRequest(`/api/jobs/employer/vacancies/${encodeURIComponent(id)}/applications`); return Array.isArray(data) ? data : []; }
export async function updateEmployerApplicationStatus(id: string, status: string): Promise<any> { return apiRequest(`/api/jobs/employer/applications/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }); }
export async function applyToJob(id: string, coverNote = ''): Promise<any> { return apiRequest(`/api/jobs/${id}/apply`, { method: 'POST', body: JSON.stringify({ coverNote }) }); }
export async function getMyJobApplications(): Promise<any[]> { return apiRequest('/api/jobs/me/applications'); }
export async function getMyJobResumes(): Promise<any[]> { return apiRequest('/api/jobs/me/resumes'); }
export async function updateMyJobResumeStatus(id: string, status: 'open' | 'closed'): Promise<any> {
  return apiRequest(`/api/jobs/me/resumes/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}
export async function getCommunityPosts(topic?: string, opts?: { saved?: boolean }): Promise<any[]> { const params = new URLSearchParams(); if (topic && topic !== 'Все') params.set('topic', topic); if (opts?.saved) params.set('saved', '1'); const q = params.toString() ? `?${params.toString()}` : ''; return apiRequest(`/api/community/posts${q}`); }
export async function createCommunityPost(data: { content: string; tags?: string[]; kind?: string }): Promise<any> { return apiRequest('/api/community/posts', { method: 'POST', body: JSON.stringify(data) }); }
export async function likeCommunityPost(id: string): Promise<any> { return apiRequest(`/api/community/posts/${id}/like`, { method: 'POST' }); }
export async function saveCommunityPost(id: string): Promise<{ saved: boolean }> { return apiRequest(`/api/community/posts/${id}/save`, { method: 'POST' }); }
export async function getCommunityComments(postId: string): Promise<any[]> { return apiRequest(`/api/community/posts/${postId}/comments`); }
export async function addCommunityComment(postId: string, content: string): Promise<any> { return apiRequest(`/api/community/posts/${postId}/comments`, { method: 'POST', body: JSON.stringify({ content }) }); }
export async function searchCommunityPeople(q: string): Promise<any[]> { return apiRequest(`/api/community/people?q=${encodeURIComponent(q)}`); }
export async function getDmInbox(): Promise<any[]> { return apiRequest('/api/community/dm'); }
export async function getDmUnreadCount(): Promise<{ unread: number }> { return apiRequest('/api/community/dm/unread-count'); }
export async function openDm(userId: string): Promise<{ id: string; peer: any }> { return apiRequest('/api/community/dm/open', { method: 'POST', body: JSON.stringify({ userId }) }); }
export async function getDmMessages(conversationId: string): Promise<{ messages: any[]; peer: any }> { return apiRequest(`/api/community/dm/${conversationId}/messages`); }
export async function sendDmMessage(conversationId: string, body: string): Promise<any> { return apiRequest(`/api/community/dm/${conversationId}/messages`, { method: 'POST', body: JSON.stringify({ body }) }); }
export async function getAdminStats(): Promise<any> { return apiRequest('/api/admin/stats'); }
export async function getAdminClinics(): Promise<any> { return apiRequest('/api/admin/clinics'); }
export async function getAdminClinic(id: string): Promise<any> { return apiRequest(`/api/admin/clinics/${id}`); }
export async function createAdminClinic(data: any): Promise<any> { return apiRequest('/api/admin/clinics', { method: 'POST', body: JSON.stringify(data) }); }
export async function updateAdminClinic(id: string, data: any): Promise<any> { return apiRequest(`/api/admin/clinics/${id}`, { method: 'PUT', body: JSON.stringify(data) }); }
export async function deleteAdminClinic(id: string): Promise<any> { return apiRequest(`/api/admin/clinics/${id}`, { method: 'DELETE' }); }
export async function toggleAdminClinic(id: string): Promise<any> { return apiRequest(`/api/admin/clinics/${id}/toggle`, { method: 'PATCH' }); }
export async function changeAdminClinicPlan(id: string, plan: string): Promise<any> { return apiRequest(`/api/admin/clinics/${id}/plan`, { method: 'PATCH', body: JSON.stringify({ plan }) }); }
export async function extendAdminClinic(id: string, months: number): Promise<any> { return apiRequest(`/api/admin/clinics/${id}/extend`, { method: 'PATCH', body: JSON.stringify({ months }) }); }
export async function getAdminUsers(params?: { clinicId?: string; platformRole?: string }): Promise<any> { const q = new URLSearchParams(); if (params?.clinicId) q.set('clinicId', params.clinicId); if (params?.platformRole) q.set('platformRole', params.platformRole); const qs = q.toString(); return apiRequest(`/api/admin/users${qs ? '?' + qs : ''}`); }
export async function createAdminUser(data: any): Promise<any> { return apiRequest('/api/admin/users', { method: 'POST', body: JSON.stringify(data) }); }
export async function resetAdminUserPassword(id: string, password: string): Promise<any> { return apiRequest(`/api/admin/users/${id}/password`, { method: 'PATCH', body: JSON.stringify({ password }) }); }
export async function deleteAdminUser(id: string): Promise<any> { return apiRequest(`/api/admin/users/${id}`, { method: 'DELETE' }); }
export async function getAdminSupport(): Promise<any> { return apiRequest('/api/admin/support'); }
export async function createAdminSupport(data: any): Promise<any> { return apiRequest('/api/admin/support', { method: 'POST', body: JSON.stringify(data) }); }
export async function deleteAdminSupport(id: string): Promise<any> { return apiRequest(`/api/admin/support/${id}`, { method: 'DELETE' }); }
export interface PlatformAdminAccount {
  id: string; email: string; firstName: string; lastName: string;
  role: 'SUPERADMIN'; isActive: boolean; createdAt: string;
}
export async function getPlatformAdmins(): Promise<PlatformAdminAccount[]> {
  return apiRequest('/api/admin/platform-admins');
}
export async function createPlatformAdmin(data: { name: string; email: string }): Promise<PlatformAdminAccount & { tempPassword: string }> {
  return apiRequest('/api/admin/platform-admins', { method: 'POST', body: JSON.stringify(data) });
}
export async function updatePlatformAdminStatus(id: string, isActive: boolean): Promise<{ updated: PlatformAdminAccount; sessionsRevoked: number }> {
  return apiRequest(`/api/admin/platform-admins/${id}/status`, { method: 'PATCH', body: JSON.stringify({ isActive }) });
}
export async function resetPlatformAdminPassword(id: string): Promise<{ tempPassword: string; sessionsRevoked: number }> {
  return apiRequest(`/api/admin/platform-admins/${id}/reset-password`, { method: 'POST', body: '{}' });
}
export async function expireAdminSupportSessions(id: string): Promise<{ sessionsRevoked: number }> { return apiRequest(`/api/admin/support/${id}/sessions/expire-all`, { method: 'POST', body: '{}' }); }
export async function resetAdminSupportPassword(id: string): Promise<{ id: string; name: string; tempPassword: string; sessionsRevoked: number }> { return apiRequest(`/api/admin/support/${id}/reset-password`, { method: 'POST', body: '{}' }); }
export async function getComplianceDashboard(): Promise<any> { return apiRequest('/api/compliance/dashboard'); }
export async function getSessions(): Promise<any> { return apiRequest('/api/compliance/sessions'); }
export async function expireSession(id: string): Promise<any> { return apiRequest(`/api/compliance/sessions/${id}/expire`, { method: 'POST', body: '{}' }); }
export async function expireAllSessions(): Promise<any> { return apiRequest('/api/compliance/sessions/expire-all', { method: 'POST', body: '{}' }); }
export async function getConsents(): Promise<any> { return apiRequest('/api/compliance/consents'); }
export interface ConsentEvidenceEvent {
  id: string;
  type: string;
  version: string;
  accepted: boolean;
  documentHash: string | null;
  documentLocale: string | null;
  documentStatus: string;
  purposeCode: string | null;
  documentLink: string | null;
  createdAt: string;
}
export async function getConsentHistory(): Promise<ConsentEvidenceEvent[]> {
  return apiRequest('/api/compliance/consents/history');
}
export interface RequiredConsentItem {
  type: string;
  title: string;
  requiredVersion: string;
  acceptedVersion: string | null;
  status: 'accepted' | 'missing' | 'stale' | 'unpublished';
  mandatory: boolean;
  documentStatus?: 'DRAFT' | 'PUBLISHED';
  link?: string;
}
export interface RequiredConsentStatus {
  audience: string;
  organizationId?: string | null;
  organizationType?: string | null;
  allSatisfied: boolean;
  pending: string[];
  items: RequiredConsentItem[];
}
export async function getRequiredConsents(): Promise<RequiredConsentStatus> { return apiRequest('/api/compliance/consents/required'); }
export async function getPatientRequiredConsents(): Promise<RequiredConsentStatus> { return apiRequest('/api/patient-portal/consents/required'); }
export function updateConsent(type: string, accepted: true, version: string): Promise<any>;
export function updateConsent(type: string, accepted: false): Promise<any>;
export async function updateConsent(type: string, accepted: boolean, version?: string): Promise<any> {
  return apiRequest('/api/compliance/consents', {
    method: 'POST',
    body: JSON.stringify({ type, accepted, ...(accepted && version ? { version } : {}) }),
  });
}
export async function getMedicalAccessLogs(patientId: string): Promise<any> { return apiRequest(`/api/compliance/medical/${patientId}`); }
export async function getAIActions(): Promise<any> { return apiRequest('/api/compliance/ai'); }
export async function confirmAIAction(id: string): Promise<any> { return apiRequest(`/api/compliance/ai/${id}/confirm`, { method: 'POST', body: '{}' }); }
export async function getDiagnosticsDashboard(scope: { clinicId?: string; centerId?: string; labId?: string } = {}): Promise<any> { const q = new URLSearchParams(); if (scope.clinicId) q.set('clinicId', scope.clinicId); if (scope.centerId) q.set('centerId', scope.centerId); if (scope.labId) q.set('labId', scope.labId); const qs = q.toString(); return apiRequest(`/api/diagnostics/dashboard${qs ? `?${qs}` : ''}`); }
export async function markDiagnosticReferralPaid(id: string, payload?: { cost?: number; platformFee?: number }): Promise<any> { return apiRequest(`/api/diagnostics/referrals/${id}/mark-paid`, { method: 'POST', body: JSON.stringify(payload ?? {}) }); }
export async function getDiagnosticsCenterDashboard(centerId: string): Promise<any> { return getDiagnosticsDashboard({ centerId }); }
export async function getDiagnosticCenters(search?: string, city?: string): Promise<any> { const q = new URLSearchParams(); if (search) q.set('search', search); if (city) q.set('city', city); return apiRequest(`/api/diagnostics/centers?${q}`); }
export async function getDiagnosticCenter(id: string): Promise<any> { return apiRequest(`/api/diagnostics/centers/${id}`); }
export async function createDiagnosticCenter(data: any): Promise<any> { return apiRequest('/api/diagnostics/centers', { method: 'POST', body: JSON.stringify(data) }); }
export async function updateDiagnosticCenter(id: string, data: any): Promise<any> { return apiRequest(`/api/diagnostics/centers/${id}`, { method: 'PATCH', body: JSON.stringify(data) }); }
export async function getDiagnosticLaboratories(search?: string): Promise<any> { const q = search ? `?search=${search}` : ''; return apiRequest(`/api/diagnostics/laboratories${q}`); }
export async function createDiagnosticLaboratory(data: any): Promise<any> { return apiRequest('/api/diagnostics/laboratories', { method: 'POST', body: JSON.stringify(data) }); }
export async function joinOrganizationByInvite(code: string): Promise<any> { return apiRequest('/api/iam/join-by-invite', { method: 'POST', body: JSON.stringify({ code }) }); }
export async function googleSignIn(idToken: string): Promise<any> { return apiRequest('/api/auth/google', { method: 'POST', body: JSON.stringify({ idToken }) }); }
export async function linkPatientToClinic(data: { clinicId: string; phone?: string }): Promise<any> { return apiRequest('/api/patient-portal/link', { method: 'POST', body: JSON.stringify(data) }); }
export async function lookupOrganizationInvite(code: string): Promise<any> { return apiRequest(`/api/iam/invitations/lookup?code=${encodeURIComponent(code)}`); }
export async function getOrganizationMemberAccess(userId: string): Promise<any> { return apiRequest(`/api/iam/members/${encodeURIComponent(userId)}/access`); }
export async function getEmployerOrganizationMembers(): Promise<any> { return apiRequest('/api/iam/members'); }
export async function saveOrganizationMemberAccess(userId: string, overrides: Array<{ permissionKey: string; effect: 'ALLOW' | 'DENY'; reason?: string | null; expiresAt?: string | null }>): Promise<any> {
  return apiRequest(`/api/iam/members/${encodeURIComponent(userId)}/access`, { method: 'PUT', body: JSON.stringify({ overrides }) });
}
export async function getOrganizationInvitations(organizationId: string): Promise<any> { return apiRequest(`/api/iam/invitations?organizationId=${encodeURIComponent(organizationId)}`); }
export async function createOrganizationInvitation(data: { organizationId: string; role?: string; email?: string; expiresInDays?: number }): Promise<any> { return apiRequest('/api/iam/invitations', { method: 'POST', body: JSON.stringify(data) }); }
export async function revokeOrganizationInvitation(id: string): Promise<any> { return apiRequest(`/api/iam/invitations/${encodeURIComponent(id)}/revoke`, { method: 'POST' }); }
export async function updateOrganizationMemberRole(userId: string, role: string): Promise<any> { return apiRequest(`/api/iam/members/${encodeURIComponent(userId)}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }); }
export async function removeOrganizationMember(userId: string): Promise<any> { return apiRequest(`/api/iam/members/${encodeURIComponent(userId)}`, { method: 'DELETE' }); }
export async function updateDiagnosticLaboratory(id: string, data: any): Promise<any> { return apiRequest(`/api/diagnostics/laboratories/${id}`, { method: 'PATCH', body: JSON.stringify(data) }); }
export async function getDiagnosticStudies(centerId?: string, category?: string): Promise<any> { const q = new URLSearchParams(); if (centerId) q.set('centerId', centerId); if (category) q.set('category', category); return apiRequest(`/api/diagnostics/studies?${q}`); }
export async function getDiagnosticLabTests(labId?: string, category?: string): Promise<any> { const q = new URLSearchParams(); if (labId) q.set('labId', labId); if (category) q.set('category', category); return apiRequest(`/api/diagnostics/lab-tests?${q}`); }
export async function getDiagnosticReferrals(params: Record<string, string> = {}): Promise<any> { return apiRequest(`/api/diagnostics/referrals?${new URLSearchParams(params)}`); }
export async function getDiagnosticReferral(id: string): Promise<any> { return apiRequest(`/api/diagnostics/referrals/${id}`); }
export async function createDiagnosticReferral(data: any): Promise<any> { return apiRequest('/api/diagnostics/referrals', { method: 'POST', body: JSON.stringify(data) }); }
export async function updateDiagnosticReferral(id: string, data: any): Promise<any> { return apiRequest(`/api/diagnostics/referrals/${id}`, { method: 'PATCH', body: JSON.stringify(data) }); }
export async function changeDiagnosticReferralStatus(id: string, status: string, reason?: string, extra?: Record<string, any>): Promise<any> { return apiRequest(`/api/diagnostics/referrals/${id}/status`, { method: 'POST', body: JSON.stringify({ status, reason, ...extra }) }); }
export async function deleteDiagnosticReferral(id: string): Promise<any> { return apiRequest(`/api/diagnostics/referrals/${id}`, { method: 'DELETE' }); }
export async function addDiagnosticComment(referralId: string, text: string): Promise<any> { return apiRequest(`/api/diagnostics/referrals/${referralId}/comments`, { method: 'POST', body: JSON.stringify({ text }) }); }
export async function uploadDiagnosticFile(data: { referralId: string; file: File }): Promise<any> {
  const form = new FormData();
  form.set('file', data.file);
  return apiRequest(`/api/diagnostics/referrals/${encodeURIComponent(data.referralId)}/files/upload`, {
    method: 'POST',
    body: form,
  });
}
export async function getDiagnosticReferralFileDownloadUrl(referralId: string, fileId: string): Promise<{
  url: string;
  expiresInSeconds: number;
  fileName: string;
  fileType: string;
}> {
  return apiRequest(
    `/api/diagnostics/referrals/${encodeURIComponent(referralId)}/files/${encodeURIComponent(fileId)}/download-url`,
  );
}
export async function deleteDiagnosticFile(id: string): Promise<any> { return apiRequest(`/api/diagnostics/referral-files/${id}`, { method: 'DELETE' }); }
export async function aiGenerateDiagnosticResult(referralId: string): Promise<any> { return apiRequest(`/api/diagnostics/referrals/${referralId}/ai-result`, { method: 'POST', body: '{}' }); }
export async function signDiagnosticResult(referralId: string, reportText: string, conclusion?: string): Promise<any> { return apiRequest(`/api/diagnostics/referrals/${referralId}/results/sign`, { method: 'POST', body: JSON.stringify({ reportText, conclusion }) }); }
export async function amendDiagnosticResult(referralId: string, data: {
  reportText: string;
  conclusion: string;
  changeReason: string;
}): Promise<any> {
  return apiRequest(`/api/diagnostics/referrals/${encodeURIComponent(referralId)}/results/amend`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}
export async function submitDiagnosticsRegistration(data: { type: 'center' | 'laboratory'; name: string; city?: string; address?: string; phone?: string; email?: string; comment?: string }): Promise<any> { return apiRequest('/api/diagnostics/register', { method: 'POST', body: JSON.stringify(data) }); }
export async function getDiagnosticsRegistrations(status?: string): Promise<any> { return apiRequest(`/api/diagnostics/registrations${status ? `?status=${status}` : ''}`); }
export async function approveDiagnosticsRegistration(id: string): Promise<any> { return apiRequest(`/api/diagnostics/registrations/${id}/approve`, { method: 'POST', body: '{}' }); }
export async function rejectDiagnosticsRegistration(id: string, reason?: string): Promise<any> { return apiRequest(`/api/diagnostics/registrations/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }); }
export async function seedDiagnosticsTestData(): Promise<any> { return apiRequest('/api/diagnostics/seed-test-data', { method: 'POST', body: '{}' }); }
export const getDiagnosticsCenterPricing = (centerId: string) => getDiagnosticStudies(centerId);
export const updateDiagnosticsCenterPricing = (centerId: string, studies: { id: string; price: number }[]) => apiRequest(`/api/diagnostics/centers/${centerId}/pricing`, { method: 'PATCH', body: JSON.stringify({ studies }) });
export const createDiagnosticsCenterStudy = (centerId: string, data: { name: string; category: string; price?: number; description?: string; durationMin?: number }) => apiRequest(`/api/diagnostics/centers/${centerId}/pricing`, { method: 'POST', body: JSON.stringify(data) });
export const getDiagnosticsLabPricing = (labId: string) => getDiagnosticLabTests(labId);
export const updateDiagnosticsLabPricing = (labId: string, tests: { id: string; price: number }[]) => apiRequest(`/api/diagnostics/laboratories/${labId}/pricing`, { method: 'PATCH', body: JSON.stringify({ tests }) });
export const getDiagnosticsCenterPayments = (centerId: string) => getDiagnosticReferrals({ centerId });
export interface DiagnosticsPartnerFinanceAccess {
  canReadOrganizationFinance: boolean;
  canManageOrganizationFinance: boolean;
}
export const getDiagnosticsPartnerFinanceAccess = (kind: 'CENTER' | 'LAB', organizationId: string) =>
  apiRequest(`/api/diagnostics/${kind === 'CENTER' ? 'centers' : 'laboratories'}/${encodeURIComponent(organizationId)}/finance/access`);
export const getDiagnosticsCenterFinance = (centerId: string) => apiRequest(`/api/diagnostics/centers/${encodeURIComponent(centerId)}/finance`);
export interface DiagnosticCenterCashierBooking {
  id: string;
  patientName: string;
  date: string;
  time: string;
  status: string;
  source: 'WALK_IN' | 'PUBLIC_ONLINE';
  priceMinorSnapshot: string | null;
  branchId: string | null;
}
export const getDiagnosticsCenterCashierBookings = (centerId: string) =>
  apiRequest(`/api/diagnostics/centers/${encodeURIComponent(centerId)}/cashier/bookings`);
export const collectDiagnosticsCenterBookingCashPayment = (
  centerId: string,
  payload: { bookingId: string; paymentMethod: 'cash' | 'card' | 'other' },
) => apiRequest(`/api/diagnostics/centers/${encodeURIComponent(centerId)}/cashier/bookings/collect`, {
  method: 'POST',
  body: JSON.stringify(payload),
});

export const requestDiagnosticsCenterPayout = (centerId: string, amount: string, idempotencyKey: string = crypto.randomUUID()) => apiRequest(`/api/diagnostics/centers/${encodeURIComponent(centerId)}/payouts`, { method: 'POST', headers: { 'Idempotency-Key': idempotencyKey }, body: JSON.stringify({ amount: amount.trim() }) });
export interface PartnerFinancePeriodRange { periodStart: string; periodEnd: string; }
export interface PartnerFinanceRefundPayload {
  operationId: string;
  amount: string;
  reason: string;
  externalReference: string;
  idempotencyKey: string;
}
export const getDiagnosticsCenterFinanceLedger = (centerId: string, params: { from?: string; to?: string; branchId?: string } = {}) => {
  const query = new URLSearchParams();
  if (params.from) query.set('from', params.from);
  if (params.to) query.set('to', params.to);
  if (params.branchId) query.set('branchId', params.branchId);
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return apiRequest(`/api/diagnostics/centers/${encodeURIComponent(centerId)}/finance/ledger${suffix}`);
};
export const recordDiagnosticsCenterFinanceRefund = (centerId: string, payload: PartnerFinanceRefundPayload) =>
  apiRequest(`/api/diagnostics/centers/${encodeURIComponent(centerId)}/finance/refunds`, { method: 'POST', body: JSON.stringify(payload) });
export const getDiagnosticsCenterFinancePeriodCloses = (centerId: string, branchId?: string) => {
  const suffix = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
  return apiRequest(`/api/diagnostics/centers/${encodeURIComponent(centerId)}/finance/period-closes${suffix}`);
};
export const closeDiagnosticsCenterFinancePeriod = (centerId: string, payload: PartnerFinancePeriodRange) =>
  apiRequest(`/api/diagnostics/centers/${encodeURIComponent(centerId)}/finance/period-closes`, { method: 'POST', body: JSON.stringify(payload) });


export const collectDiagnosticsCashierPayment = (centerId: string, payload: { referralId: string; cost: string; paymentMethod: 'cash' | 'card' | 'other' }) => apiRequest(`/api/diagnostics/centers/${centerId}/cashier/collect`, { method: 'POST', body: JSON.stringify(payload) });
export const createDiagnosticsLabTest = (labId: string, data: { name: string; category: string; price?: number }) => apiRequest(`/api/diagnostics/laboratories/${labId}/pricing`, { method: 'POST', body: JSON.stringify(data) });
export const collectDiagnosticsLabCashierPayment = (labId: string, payload: { referralId: string; cost: string; paymentMethod: 'cash' | 'card' | 'other' }) => apiRequest(`/api/diagnostics/laboratories/${labId}/cashier/collect`, { method: 'POST', body: JSON.stringify(payload) });
export async function getDiagnosticsLabDashboard(labId: string): Promise<any> { return getDiagnosticsDashboard({ labId }); }
export const getDiagnosticsLabPayments = (labId: string) => getDiagnosticReferrals({ labId });
export type DiagnosticsPartnerCashRegisterKind = 'CENTER' | 'LAB';
export async function getDiagnosticsPartnerCashRegister(kind: DiagnosticsPartnerCashRegisterKind, ownerId: string, params: { from?: string; to?: string } = {}): Promise<any> {
  const segment = kind === 'CENTER' ? 'centers' : 'laboratories';
  const query = new URLSearchParams();
  if (params.from) query.set('from', params.from);
  if (params.to) query.set('to', params.to);
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return apiRequest(`/api/diagnostics/${segment}/${encodeURIComponent(ownerId)}/cashier/register${suffix}`);
}

export interface DiagnosticsSettlementsResponse {
  items: Array<{
    id: string;
    ownerType: 'CENTER' | 'LAB';
    ownerId: string;
    periodStart: string;
    periodEnd: string;
    referralCount: number;
    commissionMinor: string;
    status: 'open' | 'invoiced' | 'paid' | 'void';
    dueDate: string | null;
    paidAt: string | null;
  }>;
  count: number;
  canRequestPayment: boolean;
}
export async function getDiagnosticsSettlements(): Promise<DiagnosticsSettlementsResponse> {
  return apiRequest('/api/diagnostics/settlements');
}
export async function requestDiagnosticsSettlementPayment(settlementId: string): Promise<any> {
  return apiRequest(`/api/diagnostics/settlements/${encodeURIComponent(settlementId)}/pay`, {
    method: 'POST',
    body: '{}',
  });
}

export async function getDentalLabTeam(organizationId?: string): Promise<any[]> {
  const query = organizationId ? `?organizationId=${encodeURIComponent(organizationId)}` : '';
  return apiRequest(`/api/lab-orders/platform/team${query}`);
}
export async function getMedicalLabTeam(organizationId?: string): Promise<any[]> {
  const query = organizationId ? `?organizationId=${encodeURIComponent(organizationId)}` : '';
  return apiRequest(`/api/lab-orders/medical-laboratory/team${query}`);
}
export async function getDiagnosticCenterWorklistStaff(centerId: string): Promise<any[]> {
  return apiRequest('/api/diagnostics/centers/' + encodeURIComponent(centerId) + '/worklist/staff');
}
export async function assignDiagnosticCenterWorklistStaff(centerId: string, referralId: string, data: {
  operatorUserId?: string | null;
  radiologistUserId?: string | null;
}): Promise<any> {
  return apiRequest(
    '/api/diagnostics/centers/' + encodeURIComponent(centerId) + '/worklist/' + encodeURIComponent(referralId) + '/assignees',
    { method: 'PATCH', body: JSON.stringify(data) },
  );
}
export async function getDiagnosticCenterWorklistReferralDetail(centerId: string, referralId: string): Promise<any> {
  return apiRequest('/api/diagnostics/centers/' + encodeURIComponent(centerId) + '/worklist/' + encodeURIComponent(referralId));
}
export async function getDiagnosticCenterWorklist(centerId: string, params: { status?: string; priority?: string; search?: string; limit?: number; offset?: number } = {}): Promise<any> {
  const q = new URLSearchParams();
  if (params.status) q.set('status', params.status);
  if (params.priority) q.set('priority', params.priority);
  if (params.search) q.set('search', params.search);
  if (params.limit) q.set('limit', String(params.limit));
  if (params.offset) q.set('offset', String(params.offset));
  return apiRequest('/api/diagnostics/centers/' + encodeURIComponent(centerId) + '/worklist?' + q.toString());
}
export async function getDiagnosticModalities(centerId: string): Promise<any> {
  return apiRequest('/api/diagnostics/centers/' + encodeURIComponent(centerId) + '/modalities');
}
export async function createDiagnosticModality(centerId: string, data: {
  name: string; kind: string; manufacturer?: string; model?: string; serialNumber?: string;
  room?: string; aeTitle?: string; nextMaintenanceAt?: string;
}): Promise<any> {
  return apiRequest('/api/diagnostics/centers/' + encodeURIComponent(centerId) + '/modalities', { method: 'POST', body: JSON.stringify(data) });
}
export async function updateDiagnosticModality(centerId: string, modalityId: string, data: Record<string, unknown>): Promise<any> {
  return apiRequest('/api/diagnostics/centers/' + encodeURIComponent(centerId) + '/modalities/' + encodeURIComponent(modalityId), { method: 'PATCH', body: JSON.stringify(data) });
}
export async function assignDiagnosticModality(centerId: string, referralId: string, modalityId: string | null): Promise<any> {
  return apiRequest('/api/diagnostics/centers/' + encodeURIComponent(centerId) + '/worklist/' + encodeURIComponent(referralId) + '/modality', { method: 'PATCH', body: JSON.stringify({ modalityId }) });
}
export const getDiagnosticsCommissionRules = () => apiRequest('/api/diagnostics/commission-rules');
export const createDiagnosticsCommissionRule = (data: { centerId?: string; labId?: string; percentBps: number; description?: string }) => apiRequest('/api/diagnostics/commission-rules', { method: 'POST', body: JSON.stringify(data) });
export const getDiagnosticsStats = () => apiRequest('/api/diagnostics/stats');
export async function getProductPresets(params?: { categoryId?: string; search?: string }): Promise<any> { const q = new URLSearchParams(); if (params?.categoryId) q.set('categoryId', params.categoryId); if (params?.search) q.set('search', params.search); return apiRequest(`/api/shop/product-presets${q.toString() ? `?${q}` : ''}`); }
export async function quickAddPreset(presetId: string, price: number, stock?: number): Promise<any> { return apiRequest('/api/shop/product-presets/quick-add', { method: 'POST', body: JSON.stringify({ presetId, price, stock }) }); }
export async function seedProductPresets(): Promise<any> { return apiRequest('/api/shop/product-presets/seed', { method: 'POST', body: '{}' }); }
export async function getOrganizations(params: { type?: string; search?: string; page?: number; limit?: number } = {}): Promise<{ data: any[]; pagination: any }> { const q = new URLSearchParams(); if (params.type) q.set('type', params.type); if (params.search) q.set('search', params.search); if (params.page) q.set('page', String(params.page)); if (params.limit) q.set('limit', String(params.limit)); return apiRequest(`/api/organizations${q.toString() ? `?${q}` : ''}`); }
export async function getOrganization(id: string): Promise<any> { return apiRequest(`/api/organizations/${id}`); }
export async function createOrganization(data: { name: string; type: string; taxId?: string; address?: string; phone?: string; email?: string; contacts?: any; settings?: any }): Promise<any> { return apiRequest('/api/organizations', { method: 'POST', body: JSON.stringify(data) }); }
export async function updateOrganization(id: string, data: any): Promise<any> { return apiRequest(`/api/organizations/${id}`, { method: 'PATCH', body: JSON.stringify(data) }); }
export async function deleteOrganization(id: string): Promise<any> { return apiRequest(`/api/organizations/${id}`, { method: 'DELETE' }); }
export async function getPersons(params: { personType?: string; organizationId?: string; search?: string; page?: number; limit?: number } = {}): Promise<{ data: any[]; pagination: any }> { const q = new URLSearchParams(); if (params.personType) q.set('personType', params.personType); if (params.organizationId) q.set('organizationId', params.organizationId); if (params.search) q.set('search', params.search); if (params.page) q.set('page', String(params.page)); if (params.limit) q.set('limit', String(params.limit)); return apiRequest(`/api/persons${q.toString() ? `?${q}` : ''}`); }
export async function getPerson(id: string): Promise<any> { return apiRequest(`/api/persons/${id}`); }
export async function createPerson(data: { fullName: string; personType: string; organizationId?: string; userId?: string; phone?: string; email?: string; specialization?: string; bio?: string; contacts?: any }): Promise<any> { return apiRequest('/api/persons', { method: 'POST', body: JSON.stringify(data) }); }
export async function updatePerson(id: string, data: any): Promise<any> { return apiRequest(`/api/persons/${id}`, { method: 'PATCH', body: JSON.stringify(data) }); }
export async function deletePerson(id: string): Promise<any> { return apiRequest(`/api/persons/${id}`, { method: 'DELETE' }); }
export async function getOrganizationTypes(): Promise<any> { return apiRequest('/api/iam/types'); }
export async function getRoles(): Promise<any> { return apiRequest('/api/iam/roles'); }
export async function assignPersonRole(personId: string, roleId: string, scopeType?: string, scopeId?: string): Promise<any> { return apiRequest(`/api/iam/persons/${personId}/roles`, { method: 'POST', body: JSON.stringify({ roleId, scopeType, scopeId }) }); }
export async function removePersonRole(personId: string, roleId: string): Promise<any> { return apiRequest(`/api/iam/persons/${personId}/roles/${roleId}`, { method: 'DELETE' }); }
export interface PatientAiStatus {
  linked: boolean;
  ageEligible: boolean;
  consented: boolean;
  aiConsentRevocationAvailable: boolean;
  consentDocumentStatus: 'DRAFT' | 'PUBLISHED';
  consentDocumentVersion: string | null;
  consentDocumentHash: string | null;
  consentDocumentLink: string | null;
  imageAnalysisConsented: boolean;
  imageConsentRevocationAvailable: boolean;
  imageConsentDocumentStatus: 'DRAFT' | 'PUBLISHED';
  imageConsentDocumentVersion: string | null;
  imageConsentDocumentHash: string | null;
  imageConsentDocumentLink: string | null;
  remaining: number;
  dailyLimit: number;
}
export interface PatientAiMessage { id: string; role: 'user' | 'assistant'; content: string; createdAt: string; }
export interface PatientAiReply { reply: string; toolsUsed: string[]; data: Record<string, unknown>; remaining: number; }
export async function getPatientAiStatus(): Promise<PatientAiStatus> { const res = await apiRequest('/api/patient-portal/ai/status'); return res.data ?? res; }
export function setPatientAiConsent(accepted: true, version: string): Promise<{ consented: boolean; version: string }>;
export function setPatientAiConsent(accepted: false): Promise<{ consented: boolean; version: string }>;
export async function setPatientAiConsent(accepted: boolean, version?: string): Promise<{ consented: boolean; version: string }> {
  const res = await apiRequest('/api/patient-portal/ai/consent', {
    method: 'POST',
    body: JSON.stringify({ accepted, ...(accepted && version ? { version } : {}) }),
  });
  return res.data ?? res;
}
export async function acceptPatientAiConsent(version: string): Promise<{ consented: boolean; version: string }> {
  return setPatientAiConsent(true, version);
}
export async function getPatientAiHistory(): Promise<PatientAiMessage[]> { const res = await apiRequest('/api/patient-portal/ai/history'); return res.data ?? res ?? []; }
export async function sendPatientAiMessage(text: string): Promise<PatientAiReply> { const res = await apiRequest('/api/patient-portal/ai/chat', { method: 'POST', body: JSON.stringify({ text }) }); return res.data ?? res; }
export type ConversationStatus = 'WAITING' | 'LIVE' | 'RESOLVED';
export interface ConversationMessage { id: string; authorType: 'PATIENT' | 'STAFF' | 'SYSTEM'; body: string; createdAt: string; }
export interface PatientConversationView { id: string; status: ConversationStatus; createdAt: string; messages: ConversationMessage[]; }
export async function getCurrentConversation(): Promise<PatientConversationView | null> { const res = await apiRequest('/api/patient-portal/conversation'); return res.data ?? res ?? null; }
export async function sendConversationMessage(text: string): Promise<ConversationMessage> { const res = await apiRequest('/api/patient-portal/conversation/message', { method: 'POST', body: JSON.stringify({ text }) }); return res.data ?? res; }
export async function conversationStreamUrl(): Promise<string> { const res = await apiRequest('/api/patient-portal/conversation/ticket', { method: 'POST' }); const ticket = (res.data ?? res)?.ticket || ''; return `${API_URL}/api/patient-portal/conversation/stream?ticket=${encodeURIComponent(ticket)}`; }
export interface InboxConversationSummary { id: string; clinicId: string; status: ConversationStatus; escalationReason: string | null; lastPatientMessageAt: string | null; lastStaffMessageAt: string | null; createdAt: string; patientUser: { id: string; firstName: string; lastName: string; phone: string | null }; assignedTo: { id: string; firstName: string; lastName: string } | null; }
export interface InboxThread { conversation: InboxConversationSummary; messages: ConversationMessage[]; }
export async function getInboxConversations(status?: ConversationStatus): Promise<InboxConversationSummary[]> { const res = await apiRequest(`/api/patient-inbox/conversations${status ? `?status=${status}` : ''}`); return res.data ?? res ?? []; }
export async function getInboxThread(id: string): Promise<InboxThread> { const res = await apiRequest(`/api/patient-inbox/conversations/${id}`); return res.data ?? res; }
export async function claimInboxConversation(id: string): Promise<InboxConversationSummary> { const res = await apiRequest(`/api/patient-inbox/conversations/${id}/claim`, { method: 'POST' }); return res.data ?? res; }
export async function replyToInboxConversation(id: string, text: string): Promise<ConversationMessage> { const res = await apiRequest(`/api/patient-inbox/conversations/${id}/reply`, { method: 'POST', body: JSON.stringify({ text }) }); return res.data ?? res; }
export async function resolveInboxConversation(id: string): Promise<InboxConversationSummary> { const res = await apiRequest(`/api/patient-inbox/conversations/${id}/resolve`, { method: 'POST' }); return res.data ?? res; }
export async function inboxStreamUrl(clinicId: string): Promise<string> { const res = await apiRequest('/api/patient-inbox/ticket', { method: 'POST' }); const ticket = (res.data ?? res)?.ticket || ''; return `${API_URL}/api/patient-inbox/stream?ticket=${encodeURIComponent(ticket)}&clinicId=${encodeURIComponent(clinicId)}`; }
export interface DeveloperApp { id: string; name: string; environment: 'sandbox' | 'production'; scopes: string[]; createdAt: string; _count?: { apiKeys: number; webhooks: number }; }
export interface DeveloperApiKeyIssued { id: string; key: string; createdAt: string; }
export interface DeveloperWebhook { id: string; url: string; events: string[]; secret: string; createdAt: string; }
export interface WebhookDelivery { id: string; event: string; status: string; statusCode?: number | null; createdAt: string; }
export interface DeveloperAppDetail extends DeveloperApp { apiKeys: { id: string; prefix: string; scopes: string[]; rateLimit: number; revokedAt: string | null; createdAt: string }[]; webhooks: { id: string; url: string; events: string[]; active: boolean; createdAt: string }[]; }
export async function listDeveloperApps(): Promise<DeveloperApp[]> { return apiRequest('/api/developer/apps'); }
export async function getDeveloperApp(id: string): Promise<DeveloperAppDetail> { return apiRequest(`/api/developer/apps/${id}`); }
export async function createDeveloperApp(data: { name: string; environment: 'sandbox' | 'production'; scopes?: string[] }): Promise<DeveloperApp> { return apiRequest('/api/developer/apps', { method: 'POST', body: JSON.stringify(data) }); }
export async function createDeveloperApiKey(appId: string): Promise<DeveloperApiKeyIssued> { return apiRequest(`/api/developer/apps/${appId}/keys`, { method: 'POST' }); }
export async function createDeveloperWebhook(data: { appId: string; url: string; events: string[] }): Promise<DeveloperWebhook> { return apiRequest('/api/developer/webhooks', { method: 'POST', body: JSON.stringify(data) }); }
export async function listWebhookDeliveries(webhookId: string): Promise<WebhookDelivery[]> { return apiRequest(`/api/developer/webhooks/${webhookId}/deliveries`); }
export type WorkflowTriggerEvent = 'patient.created' | 'patient.deleted' | 'appointment.created' | 'referral.created' | 'referral.accepted' | 'referral.completed' | 'diagnostics.result_ready' | 'labOrder.created' | 'labOrder.status_changed';
export interface WorkflowTrigger { event: WorkflowTriggerEvent; }
export type WorkflowNode = { type: 'condition'; field: string; op: 'eq' | 'neq' | 'exists' | 'contains'; value: string } | { type: 'audit'; action: string } | { type: 'notification'; userId?: string; roles?: string[]; title: string; message: string } | { type: 'log' };
export const WORKFLOW_NOTIFICATION_ROLES: { value: string; label: string }[] = [{ value: 'OWNER', label: 'Владелец' }, { value: 'ADMIN', label: 'Администратор' }, { value: 'MANAGER', label: 'Менеджер' }, { value: 'DOCTOR', label: 'Врач' }, { value: 'ASSISTANT', label: 'Ассистент' }, { value: 'CASHIER', label: 'Кассир' }];
export interface WorkflowGraph { nodes: WorkflowNode[]; }
export interface Workflow { id: string; name: string; trigger: WorkflowTrigger; graph: WorkflowGraph; status: 'draft' | 'active'; createdAt: string; updatedAt?: string; }
export interface WorkflowRun { id: string; workflowId: string; status: string; triggerData?: unknown; steps?: { type: string; ok: boolean; note?: string }[]; startedAt: string; finishedAt: string | null; }
export async function listWorkflows(): Promise<Workflow[]> { return apiRequest('/api/workflows'); }
export async function createWorkflow(data: { name: string; trigger: WorkflowTrigger; graph: WorkflowGraph; status?: 'draft' | 'active' }): Promise<Workflow> { return apiRequest('/api/workflows', { method: 'POST', body: JSON.stringify(data) }); }
export async function updateWorkflow(id: string, data: Partial<{ name: string; trigger: WorkflowTrigger; graph: WorkflowGraph; status: 'draft' | 'active' }>): Promise<Workflow> { return apiRequest(`/api/workflows/${id}`, { method: 'PATCH', body: JSON.stringify(data) }); }
export async function runWorkflow(id: string): Promise<WorkflowRun> { return apiRequest(`/api/workflows/${id}/run`, { method: 'POST' }); }
export async function listWorkflowRuns(id: string): Promise<WorkflowRun[]> { return apiRequest(`/api/workflows/${id}/runs`); }
export type MetricComputationType = 'patient_count' | 'appointment_count' | 'revenue_month' | 'gmv_total' | 'supplier_count';
export interface DataMetric { key: string; domain: string; title: string; definition: { type: MetricComputationType }; createdAt: string; }
export interface DataMetricValue { key: string; value: string | number; unit?: string; scope: string; }
export interface DashboardTile { metricKey: string; label: string; }
export interface DataDashboard { id: string; scopeType: string; scopeId: string; name: string; layout: { tiles: DashboardTile[] }; createdAt: string; }
export async function listDataMetrics(): Promise<DataMetric[]> { return apiRequest('/api/data/metrics'); }
export async function registerDataMetric(data: { key: string; domain?: string; title: string; definition: { type: MetricComputationType } }): Promise<DataMetric> { return apiRequest('/api/data/metrics', { method: 'POST', body: JSON.stringify(data) }); }
export async function getDataMetricValue(key: string, scopeId?: string): Promise<DataMetricValue> { return apiRequest(`/api/data/metrics/${encodeURIComponent(key)}/value${scopeId ? `?scopeId=${encodeURIComponent(scopeId)}` : ''}`); }
export async function listDataDashboards(scopeId?: string): Promise<DataDashboard[]> { return apiRequest(`/api/data/dashboards${scopeId ? `?scopeId=${encodeURIComponent(scopeId)}` : ''}`); }
export async function createDataDashboard(data: { name: string; layout: { tiles: DashboardTile[] }; scopeId?: string }): Promise<DataDashboard> { return apiRequest('/api/data/dashboards', { method: 'POST', body: JSON.stringify(data) }); }
export type PartnerType = 'MANUFACTURER' | 'DISTRIBUTOR' | 'ACADEMY' | 'LABORATORY' | 'OFFICIAL_PARTNER' | 'CLINIC';
export interface PartnerTier { id: string; name: string; commissionBps: number; minKpiJson?: unknown; benefitsJson?: unknown; }
export interface Partner { id: string; type: PartnerType; refType: string; refId: string; status: string; tierId?: string | null; tier?: PartnerTier | null; _count?: { kpis: number; slas: number; campaigns: number }; createdAt: string; }
export interface PartnerKpi { id: string; period: string; metricsJson: unknown; score: number; createdAt: string; }
export interface PartnerSla { id: string; metric: string; target: number; actual: number | null; breached: boolean; createdAt: string; }
export interface PartnerCampaign { id: string; name: string; budget: string; splitBps: number; startsAt: string | null; endsAt: string | null; }
export interface PartnerDetail extends Partner { kpis: PartnerKpi[]; slas: PartnerSla[]; campaigns: PartnerCampaign[]; }
export async function listPartners(): Promise<Partner[]> { return apiRequest('/api/partners'); }
export async function getPartner(id: string): Promise<PartnerDetail> { return apiRequest(`/api/partners/${id}`); }
export async function createPartner(data: { type: PartnerType; refType: string; refId: string }): Promise<Partner> { return apiRequest('/api/partners', { method: 'POST', body: JSON.stringify(data) }); }
export async function listPartnerTiers(): Promise<PartnerTier[]> { return apiRequest('/api/partners/tiers'); }
export async function createPartnerTier(data: { name: string; commissionBps: number; minKpiJson?: unknown; benefitsJson?: unknown }): Promise<PartnerTier> { return apiRequest('/api/partners/tiers', { method: 'POST', body: JSON.stringify(data) }); }
export async function assignPartnerTier(partnerId: string, tierId: string): Promise<Partner> { return apiRequest(`/api/partners/${partnerId}/tier`, { method: 'POST', body: JSON.stringify({ tierId }) }); }
export async function addPartnerKpi(partnerId: string, data: { period: string; metricsJson: unknown; score: number }): Promise<PartnerKpi> { return apiRequest(`/api/partners/${partnerId}/kpis`, { method: 'POST', body: JSON.stringify(data) }); }
export async function addPartnerSla(partnerId: string, data: { metric: string; target: number; actual?: number; direction?: 'lower_better' | 'higher_better' }): Promise<PartnerSla> { return apiRequest(`/api/partners/${partnerId}/slas`, { method: 'POST', body: JSON.stringify(data) }); }
export async function addPartnerCampaign(partnerId: string, data: { name: string; budget: number; splitBps?: number; startsAt?: string; endsAt?: string }): Promise<PartnerCampaign> { return apiRequest(`/api/partners/${partnerId}/campaigns`, { method: 'POST', body: JSON.stringify(data) }); }
export interface QualityHealthCheck { checks: { database: { status: 'ok' | 'error'; latencyMs?: number }; durableQueue: { status: 'postgres' }; realtime: { status: 'ok' } }; timestamp: string; }
export interface QualityIssue { id: string; label: string; severity: 'critical' | 'serious' | 'moderate' | 'minor'; category: 'Accessibility' | 'Code Quality'; file: string; line?: number; description: string; }
export interface QualityScanResult { scannedAt: string; filesScanned: number; items: QualityIssue[]; bundleSizeBytes: number | null; }
export async function getSystemHealth(): Promise<QualityHealthCheck> { return apiRequest('/api/health'); }
export async function runQualityScan(): Promise<QualityScanResult> { return apiRequest('/api/quality/scan', { method: 'POST' }); }

// --- Ecosystem support center ---
// The backend enforces requester ownership and SUPPORT/SUPERADMIN authorization;
// these client types describe responses only and are never an authorization source.
export type SupportTicketCategory =
  | 'ACCOUNT' | 'ACCESS' | 'WORKFLOW' | 'BILLING' | 'BUG' | 'SECURITY' | 'OTHER';
export type SupportTicketStatus =
  | 'OPEN' | 'IN_PROGRESS' | 'WAITING_FOR_USER' | 'RESOLVED' | 'CLOSED';
export type SupportTicketPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';

export interface SupportTicketUserSummary {
  id: string;
  firstName: string;
  lastName: string;
  email?: string;
  role?: string;
}
export interface SupportTicketMessage {
  id: string;
  ticketId: string;
  authorUserId: string | null;
  body: string;
  createdAt: string;
  author: SupportTicketUserSummary | null;
}
export interface SupportTicket {
  id: string;
  requesterUserId: string | null;
  assigneeUserId: string | null;
  category: SupportTicketCategory;
  status: SupportTicketStatus;
  priority: SupportTicketPriority;
  subject: string;
  description: string;
  sourcePath: string | null;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  requester: SupportTicketUserSummary | null;
  assignee: SupportTicketUserSummary | null;
  messages?: SupportTicketMessage[];
  _count?: { messages: number };
}
export interface SupportTicketQueue {
  tickets: SupportTicket[];
  pagination: { page: number; limit: number; total: number; pages: number };
}
export interface SupportTicketCreateInput {
  subject: string;
  description: string;
  category: SupportTicketCategory;
  sourcePath?: string;
}
export interface SupportTicketUpdateInput {
  status?: SupportTicketStatus;
  priority?: SupportTicketPriority;
  assigneeUserId?: string | null;
}

export async function getMySupportTickets(): Promise<SupportTicket[]> {
  return apiRequest('/api/support/mine');
}
export async function getSupportQueue(options: { status?: SupportTicketStatus | 'ALL'; q?: string } = {}): Promise<SupportTicketQueue> {
  const params = new URLSearchParams();
  if (options.status && options.status !== 'ALL') params.set('status', options.status);
  if (options.q?.trim()) params.set('q', options.q.trim().slice(0, 100));
  const query = params.toString();
  return apiRequest(`/api/support/queue${query ? `?${query}` : ''}`);
}
export async function getSupportStaff(): Promise<SupportTicketUserSummary[]> {
  return apiRequest('/api/support/staff');
}
export async function getSupportTicket(ticketId: string): Promise<SupportTicket> {
  return apiRequest(`/api/support/tickets/${encodeURIComponent(ticketId)}`);
}
export async function createSupportTicket(data: SupportTicketCreateInput): Promise<SupportTicket> {
  return apiRequest('/api/support/tickets', { method: 'POST', body: JSON.stringify(data) });
}
export async function replyToSupportTicket(ticketId: string, body: string): Promise<{ message: SupportTicketMessage; status: SupportTicketStatus }> {
  return apiRequest(`/api/support/tickets/${encodeURIComponent(ticketId)}/messages`, {
    method: 'POST',
    body: JSON.stringify({ body }),
  });
}
export async function updateSupportTicket(ticketId: string, data: SupportTicketUpdateInput): Promise<SupportTicket> {
  return apiRequest(`/api/support/tickets/${encodeURIComponent(ticketId)}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

