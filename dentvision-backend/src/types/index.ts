import type { Request } from 'express';
import type { UserRole } from '@prisma/client';

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  /** True only for the single bootstrap-provisioned platform owner identity. */
  isPlatformOwner?: boolean;
  clinicId?: string;
  // Active SUPPLIER context (set when the user switched into a supplier workspace).
  supplierId?: string;
  supplierRole?: string;
  lecturerId?: string;
  // Unified organization context (Phase 2)
  organizationId?: string;
  /** Original domain entity ID behind the active unified organization (e.g. Laboratory.id). */
  organizationOriginalId?: string;
  organizationType?: string;
  personType?: string;
  /** Branches assigned to the authenticated clinic membership. */
  branchIds?: string[];
  /** Primary branch for ASSIGNED-scope roles such as Doctor/Assistant. */
  assignedBranchId?: string;
  branchId?: string;
  /** Session this request authenticated with — carried into re-issued tokens. */
  sessionId?: string;
  isGuest?: boolean;
}

export interface ApiKeyContext {
  id: string;
  appId: string;
  scopes: string[];
}

export interface AuthRequest extends Request {
  user?: AuthUser;
  apiKey?: ApiKeyContext;
  /** Express route params are scalar strings for the named routes used by the API. */
  params: Record<string, string>;
  /** Resolved SaaS access for active clinic (planGate middleware). */
  clinicAccess?: import('../modules/billing/planEntitlements.js').ClinicAccessState;
}

export interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  clinicId?: string;
  sessionId?: string;
  supplierId?: string;
  supplierRole?: string;
  lecturerId?: string;
  // Unified organization context (Phase 2)
  organizationId?: string;
  /** Original domain entity ID behind the active unified organization. */
  organizationOriginalId?: string;
  organizationType?: string;
  personType?: string;
  branchId?: string;
  /** Explicitly selected personal/global workspace; prevents default-membership reactivation on refresh. */
  globalContext?: boolean;
  isGuest?: boolean;
}

export interface PaginatedQuery {
  page?: string;
  limit?: string;
  search?: string;
  sort?: string;
  order?: 'asc' | 'desc';
}

export interface ApiResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
  message?: string;
  /** Machine-readable error code (e.g. SUBSCRIPTION_EXPIRED, PLAN_FEATURE_REQUIRED). */
  code?: string;
  requiresDoctorConfirmation?: boolean;
  patientRecordUpdated?: boolean;
  /** Indicates a successful idempotent replay or reuse of an existing resource. */
  idempotent?: boolean;
}
