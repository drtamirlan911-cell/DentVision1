import { Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";

import prisma from "../../lib/prisma.js";
import { resolveOrganizationRoleKey } from "../../lib/authContext.js";
import { authenticate } from "../../middleware/auth.js";
import type { AuthRequest, ApiResponse } from "../../types/index.js";
import { uid } from "../../lib/helpers.js";

const progressPatchSchema = z.object({
  completedStep: z.string().refine(isAllowedOnboardingStep).optional(),
  completedSteps: z.array(z.string().refine(isAllowedOnboardingStep)).max(160).optional(),
  currentStep: z.enum(["welcome", "setup", "tour", "checklist"]).optional(),
  wizardStep: z.number().int().min(0).max(20).optional(),
  tourStep: z.number().int().min(0).max(20).optional(),
  welcomeDismissed: z.boolean().optional(),
  tourCompleted: z.boolean().optional(),
}).strict();

type ProgressPatch = z.infer<typeof progressPatchSchema>;

const ONBOARDING_STEP_IDS: ReadonlySet<string> = new Set([
  "guide.academy.course-lifecycle",
  "guide.academy.lecturer-delivery",
  "guide.clinic.capacity-and-pricing",
  "guide.clinic.accounting-reconciliation",
  "guide.clinic.intern-supervised-practice",
  "guide.clinic.doctor-visit",
  "guide.clinic.assistant-workflow",
  "guide.clinic.lab-coordination",
  "guide.clinic.front-desk",
  "guide.clinic.patient-journey",
  "guide.clinic.payment-control",
  "guide.dental-lab.production-lifecycle",
  "guide.dental-lab-remake",
  "guide.dental-lab.technician-workflow",
  "guide.diagnostic.direct-demand",
  "guide.diagnostic.finance-reconciliation",
  "guide.diagnostic.referral-lifecycle",
  "guide.diagnostic.technician-result",
  "guide.employer.hiring-pipeline",
  "guide.employer.viewer-pipeline",
  "guide.lab.finance-reconciliation",
  "guide.medical-lab-direct-intake",
  "guide.medical-lab.order-to-verified-result",
  "guide.medical-lab.technician-workflow",
  "guide.medical-lab.validation-release",
  "guide.platform.admin-safe-operations",
  "guide.platform.owner-commercial-control",
  "guide.platform.developer-operations",
  "guide.personal.general-ecosystem",
  "guide.personal.patient-booking",
  "guide.personal.student-learning",
  "guide.personal.buyer-order",
  "guide.personal.career-application",
  "guide.support.ticket-lifecycle",
  "guide.supplier.order-to-delivery",
  "guide.supplier.seller-fulfillment",
  "guide.supplier-stock-catalog",
  "academy.courses",
  "academy.profile",
  "academy.students",
  "academy.team",
  "clinic.finance",
  "clinic.first-appointment",
  "clinic.lab",
  "clinic.partners",
  "clinic.patients",
  "clinic.profile",
  "clinic.schedule",
  "clinic.services",
  "clinic.team",
  "common.help",
  "common.profile",
  "developer.audit",
  "developer.console",
  "developer.quality",
  "developer.security",
  "diagnostic.branches",
  "diagnostic.calendar",
  "diagnostic.finance",
  "diagnostic.inbox",
  "diagnostic.profile",
  "diagnostic.public-channel",
  "diagnostic.results",
  "diagnostic.services",
  "diagnostic.team",
  "employer.candidates",
  "employer.profile",
  "employer.vacancy",
  "lab.branches",
  "lab.direct-channel",
  "lab.finance",
  "lab.orders",
  "lab.production",
  "lab.profile",
  "lab.results",
  "lab.services",
  "lab.team",
  "personal.buyer.catalog",
  "personal.buyer.orders",
  "personal.buyer.profile",
  "personal.career.applications",
  "personal.career.jobs",
  "personal.career.profile",
  "personal.patient.booking",
  "personal.patient.portal",
  "personal.patient.profile",
  "personal.student.learning",
  "personal.student.profile",
  "personal.user.diagnostics",
  "personal.user.learning",
  "personal.user.market",
  "personal.user.profile",
  "personal.verified.diagnostics",
  "personal.verified.learning",
  "personal.verified.market",
  "personal.verified.profile",
  "platform.admin.audit",
  "platform.admin.console",
  "platform.admin.security",
  "platform.admin.support",
  "platform.owner.audit",
  "platform.owner.bi",
  "platform.owner.security",
  "supplier.catalog",
  "supplier.finance",
  "supplier.orders",
  "supplier.profile",
  "supplier.team",
  "support.inbox",
  "support.profile",
]);

const VERIFIED_ONBOARDING_STEP_IDS: ReadonlySet<string> = new Set([
  "academy.courses",
  "clinic.finance",
  "diagnostic.results",
  "employer.vacancy",
  "lab.direct-channel",
  "lab.production",
  "lab.results",
  "supplier.catalog",
  "supplier.orders",
]);

export function isAllowedOnboardingStep(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (value.startsWith("verified.")) {
    return VERIFIED_ONBOARDING_STEP_IDS.has(value.slice("verified.".length))
      && ONBOARDING_STEP_IDS.has(value.slice("verified.".length));
  }
  return ONBOARDING_STEP_IDS.has(value);
}

export interface OnboardingIdentity {
  scopeType: string;
  scopeId: string;
  organizationId: string | null;
  branchId: string | null;
  roleKey: string;
  contextKey: string;
}

export function buildOnboardingContextKey(input: {
  scopeType: string;
  scopeId: string;
  roleKey: string;
  branchId?: string | null;
}): string {
  const base = [
    String(input.scopeType || "PERSONAL").trim().toUpperCase(),
    String(input.scopeId || "PERSONAL").trim(),
    String(input.roleKey || "UNKNOWN").trim().toUpperCase(),
  ];
  const branchId = String(input.branchId || "").trim();

  // Preserve the original key for non-branch workspaces so existing progress
  // remains available. A real branch gets its own immutable progress context.
  if (branchId) base.push("BRANCH", branchId);
  return base.join(":").slice(0, 240);
}

export function mergeCompletedOnboardingSteps(existing: unknown, addition?: string, additions: readonly string[] = []): string[] {
  const values = Array.isArray(existing)
    ? existing.filter((value): value is string =>
      isAllowedOnboardingStep(value),
    )
    : [];
  if (isAllowedOnboardingStep(addition)) values.push(addition);
  for (const value of additions) {
    if (isAllowedOnboardingStep(value)) values.push(value);
  }
  return Array.from(new Set(values)).slice(0, 160);
}

async function resolveOnboardingIdentity(req: AuthRequest): Promise<OnboardingIdentity> {
  const user = req.user!;
  const organizationId = String(user.organizationId || "").trim() || null;
  const clinicId = String(user.clinicId || "").trim() || null;
  const supplierId = String(user.supplierId || "").trim() || null;
  const lecturerId = String(user.lecturerId || "").trim() || null;
  const scopeId = organizationId || clinicId || supplierId || lecturerId || "PERSONAL";
  const scopeType = String(
    user.organizationType
      || (clinicId ? "CLINIC" : supplierId ? "SUPPLIER" : lecturerId ? "LECTURER" : "PERSONAL"),
  ).trim().toUpperCase();

  // An active unified organization is authoritative. Do not fall back to the
  // global user role if the scoped PersonRole graph cannot be reconciled.
  const scopedRole = organizationId
    ? await resolveOrganizationRoleKey(user.id, organizationId)
    : null;
  const roleKey = String(
    organizationId
      ? (scopedRole || "UNKNOWN")
      : user.supplierRole || user.role || "UNKNOWN",
  ).trim().toUpperCase();

  return {
    scopeType,
    scopeId,
    organizationId,
    branchId: String(user.branchId || "").trim() || null,
    roleKey,
    contextKey: buildOnboardingContextKey({ scopeType, scopeId, roleKey, branchId: String(user.branchId || "").trim() || null }),
  };
}

function toProgressResponse(progress: any, identity: OnboardingIdentity) {
  const row = progress || {};
  return {
    id: row.id || null,
    contextKey: identity.contextKey,
    roleKey: identity.roleKey,
    currentStep: row.currentStep || "welcome",
    wizardStep: Number.isInteger(row.wizardStep) ? row.wizardStep : 0,
    tourStep: Number.isInteger(row.tourStep) ? row.tourStep : 0,
    completedSteps: mergeCompletedOnboardingSteps(row.completedSteps),
    welcomeDismissed: row.welcomeDismissed === true,
    tourCompleted: row.tourCompleted === true,
    updatedAt: row.updatedAt || null,
  };
}

export const onboardingRouter = Router();
onboardingRouter.use(authenticate);

/** State is always keyed from the verified session, never from a client-supplied user or organization id. */
onboardingRouter.get("/progress", async (req: AuthRequest, res) => {
  try {
    const identity = await resolveOnboardingIdentity(req);
    const progress = await prisma.onboardingProgress.findUnique({
      where: {
        userId_contextKey: {
          userId: req.user!.id,
          contextKey: identity.contextKey,
        },
      },
    });
    return res.json({
      ok: true,
      data: { progress: toProgressResponse(progress, identity) },
    } satisfies ApiResponse);
  } catch (error) {
    console.error("[onboarding] progress read failed", error);
    return res.status(503).json({
      ok: false,
      error: "Не удалось загрузить прогресс знакомства с кабинетом",
      code: "ONBOARDING_UNAVAILABLE",
    } satisfies ApiResponse);
  }
});

/** Monotonic checklist updates are merged in a serializable transaction to avoid lost concurrent clicks. */
onboardingRouter.patch("/progress", async (req: AuthRequest, res) => {
  const parsed = progressPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      ok: false,
      error: "Некорректные данные прогресса онбординга",
      code: "ONBOARDING_INVALID_PROGRESS",
    } satisfies ApiResponse);
  }

  try {
    const identity = await resolveOnboardingIdentity(req);
    const patch: ProgressPatch = parsed.data;
    let saved: any = null;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        saved = await prisma.$transaction(async (tx) => {
          const where = {
            userId_contextKey: {
              userId: req.user!.id,
              contextKey: identity.contextKey,
            },
          };
          const existing = await tx.onboardingProgress.findUnique({ where });
          const completedSteps = mergeCompletedOnboardingSteps(existing?.completedSteps, patch.completedStep, patch.completedSteps);
          return tx.onboardingProgress.upsert({
            where,
            create: {
              id: uid(),
              userId: req.user!.id,
              contextKey: identity.contextKey,
              organizationId: identity.organizationId,
              branchId: identity.branchId,
              roleKey: identity.roleKey,
              currentStep: patch.currentStep || "welcome",
              wizardStep: patch.wizardStep ?? 0,
              tourStep: patch.tourStep ?? 0,
              completedSteps,
              welcomeDismissed: patch.welcomeDismissed === true,
              tourCompleted: patch.tourCompleted === true,
            },
            update: {
              organizationId: identity.organizationId,
              branchId: identity.branchId,
              roleKey: identity.roleKey,
              completedSteps,
              ...(patch.currentStep ? { currentStep: patch.currentStep } : {}),
              ...(patch.wizardStep !== undefined ? { wizardStep: patch.wizardStep } : {}),
              ...(patch.tourStep !== undefined ? { tourStep: patch.tourStep } : {}),
              ...(patch.welcomeDismissed === true ? { welcomeDismissed: true } : {}),
              ...(patch.tourCompleted !== undefined ? { tourCompleted: patch.tourCompleted } : {}),
            },
          });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        break;
      } catch (error) {
        if (!["P2034", "P2002"].includes(String((error as { code?: string })?.code || "")) || attempt === 2) throw error;
      }
    }

    return res.json({
      ok: true,
      data: { progress: toProgressResponse(saved, identity) },
    } satisfies ApiResponse);
  } catch (error) {
    console.error("[onboarding] progress update failed", error);
    return res.status(503).json({
      ok: false,
      error: "Не удалось сохранить прогресс. Попробуйте ещё раз",
      code: "ONBOARDING_SAVE_FAILED",
    } satisfies ApiResponse);
  }
});
