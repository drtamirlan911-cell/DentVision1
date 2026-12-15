/**
 * IAM permission catalog (frontend mirror).
 *
 * Mirrors the server-side catalog in
 * `dentvision-backend/src/lib/permissions.ts` so the frontend and backend
 * speak one vocabulary (`domain.action`). After Step 2 of the IAM unification
 * the backend `/me` response will carry the effective permissions for the
 * active context and this catalog becomes the shared type + fallback matrix.
 */

export const IAM_PERMISSIONS = {
  PATIENT_READ: 'patient.read',
  PATIENT_WRITE: 'patient.write',
  PATIENT_DELETE: 'patient.delete',
  APPOINTMENT_READ: 'appointment.read',
  APPOINTMENT_WRITE: 'appointment.write',
  APPOINTMENT_DELETE: 'appointment.delete',
  INVENTORY_READ: 'inventory.read',
  INVENTORY_WRITE: 'inventory.write',
  INVENTORY_DELETE: 'inventory.delete',
  ACADEMY_MANAGE: 'academy.manage',
  ACADEMY_READ: 'academy.read',
  SHOP_READ: 'shop.read',
  SUPPLIER_MANAGE: 'supplier.manage',
  COMPLIANCE_MANAGE: 'compliance.manage',
  PLATFORM_ANALYTICS: 'platform.analytics',
  FINANCE_MANAGE: 'finance.manage',
  PARTNER_MANAGE: 'partner.manage',
  WORKFLOW_MANAGE: 'workflow.manage',
  BI_CLINIC: 'bi.clinic',
  BI_NETWORK: 'bi.network',
  BI_PLATFORM: 'bi.platform',
  BI_FINANCE: 'bi.finance',
  ADMIN_READ: 'admin.read',
  ADMIN_MANAGE: 'admin.manage',
  PLATFORM_READ: 'platform.read',
  PLATFORM_MANAGE: 'platform.manage',
  SECURITY_READ: 'security.read',
  SECURITY_MANAGE: 'security.manage',
  DIAGNOSTICS_READ: 'diagnostics.read',
  DIAGNOSTICS_WRITE: 'diagnostics.write',
  DIAGNOSTICS_MANAGE: 'diagnostics.manage',
  LAB_READ: 'lab.read',
  LAB_WRITE: 'lab.write',
  LAB_MANAGE: 'lab.manage',
  BILLING_READ: 'billing.read',
  BILLING_WRITE: 'billing.write',
  BILLING_MANAGE: 'billing.manage',
  ANALYTICS_READ: 'analytics.read',
  BI_READ: 'bi.read',
  AUDIT_READ: 'audit.read',
  STAFF_READ: 'staff.read',
  STAFF_WRITE: 'staff.write',
  STAFF_MANAGE: 'staff.manage',
  JOBS_READ: 'jobs.read',
  JOBS_WRITE: 'jobs.write',
  JOBS_MANAGE: 'jobs.manage',
} as const

export type IamPermission = (typeof IAM_PERMISSIONS)[keyof typeof IAM_PERMISSIONS] | (string & {})

/**
 * Backend UserRole enum values (Prisma). The frontend resolves to these via
 * `normalizeBackendRole` so the permission matrix is shared with the server.
 */
export const BACKEND_ROLES = [
  'SUPERADMIN',
  'PLATFORM_OWNER',
  'OWNER',
  'DIRECTOR',
  'ADMIN',
  'MANAGER',
  'DOCTOR',
  'ASSISTANT',
  'CASHIER',
  'LAB',
  'STUDENT',
  'SUPPORT',
] as const

export type BackendRole = (typeof BACKEND_ROLES)[number]
