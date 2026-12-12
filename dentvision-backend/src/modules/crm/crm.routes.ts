import { Router, type Response } from 'express';
import prisma from '../../lib/prisma.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { requireClinicalChartRead } from '../../middleware/clinicalChartAccess.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';
import { uid } from '../../lib/helpers.js';
import type { Prisma } from '@prisma/client';
import { loadClinicAccess, blockClinicWrites } from '../../middleware/planGate.js';
import { assertSameClinic, requireClinicScope } from '../../lib/clinicAccess.js';
import {
  collectPlanTeeth,
  enrichStages,
  normalizePlanItems,
  publicTreatmentPlanNotes,
  planTotal,
  stageTotal,
  type TreatmentPlanItems,
} from '../../lib/treatmentPlanShape.js';
import * as planRelease from '../patient-presentation/planRelease.service.js';
import * as presentation from '../patient-presentation/presentation.service.js';
import { linkStageReferences } from './planStageLinks.js';
import { assertTreatmentPlanDoctorInClinic, assertTreatmentPlanReferencesInClinic, TreatmentPlanReferenceError } from './treatmentPlanSecurity.js';
import { auditFromReq } from '../compliance/audit.service.js';
import {
  resolveTreatmentPlanBranchScope,
  treatmentPlanPatientBranchWhere,
  patientIsInTreatmentPlanBranchScope,
  type TreatmentPlanBranchScope,
} from './treatmentPlanBranchScope.js';

export const crmRouter = Router();

crmRouter.use(authenticate);
crmRouter.use(loadClinicAccess);
crmRouter.use(blockClinicWrites);

type TreatmentPlanPatientBranchRecord = { clinicId: string | null; branchId: string | null };

async function assertTreatmentPlanPatientBranchAccess(
  req: AuthRequest,
  res: Response,
  patient: TreatmentPlanPatientBranchRecord | null | undefined,
): Promise<boolean> {
  if (!patient) {
    res.status(404).json({ ok: false, error: 'План не найден' } satisfies ApiResponse);
    return false;
  }
  if (!assertSameClinic(req, res, patient.clinicId)) return false;
  const scope = await resolveTreatmentPlanBranchScope({
    userId: req.user?.id || '',
    clinicId: patient.clinicId || '',
    organizationId: req.user?.organizationId,
    role: String(req.user?.role || ''),
    requestedBranchId: req.user?.branchId || req.user?.assignedBranchId || null,
  });
  if (!scope || !patientIsInTreatmentPlanBranchScope(scope, patient.branchId)) {
    res.status(404).json({ ok: false, error: 'План не найден' } satisfies ApiResponse);
    return false;
  }
  return true;
}

function assertTreatmentPlanScopeResolved(
  res: Response,
  scope: TreatmentPlanBranchScope | null,
): scope is TreatmentPlanBranchScope {
  if (scope) return true;
  res.status(403).json({ ok: false, error: 'Нет доступа к филиалу' } satisfies ApiResponse);
  return false;
}

function serializePlan(plan: {
  id: string;
  patientId: string;
  title: string;
  status: string;
  items: unknown;
  price: number | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  patient?: { firstName: string; lastName: string } | null;
}) {
    const items = normalizePlanItems(plan.items);
    const stages = enrichStages(items.stages);
    const computedTotal = planTotal(stages);
    const clinicianNotes = publicTreatmentPlanNotes(plan.notes);
    return {
      id: plan.id,
      patientId: plan.patientId,
      patientName: plan.patient ? `${plan.patient.firstName} ${plan.patient.lastName}`.trim() : undefined,
      title: plan.title,
      status: plan.status,
      diagnosis: items.diagnosis ?? clinicianNotes,
      notes: clinicianNotes,
      totalBudget: computedTotal > 0 ? computedTotal : (plan.price ?? items.totalBudget ?? null),
      teeth: collectPlanTeeth(stages).length ? collectPlanTeeth(stages) : (items.teeth || []),
      stages,
      doctorId: items.doctorId || null,
      createdAt: plan.createdAt,
      updatedAt: plan.updatedAt,
    };
}

// Mandatory CRM section: Treatment Plans (Spec §05). Persists to the existing
// TreatmentPlan table; plan metadata beyond the base columns (diagnosis,
// stages, teeth, doctorId) is kept in the `items` JSON column to avoid a
// schema migration against the production database.
crmRouter.get('/:clinicId/treatment-plans', requireClinicalChartRead, async (req: AuthRequest, res) => {
  try {
    const { clinicId: paramClinicId } = req.params as { clinicId: string };
    const clinicId = requireClinicScope(req, res, { paramClinicId });
    if (!clinicId) return;

    const { patientId, status } = req.query as { patientId?: string; status?: string };
    const branchScope = await resolveTreatmentPlanBranchScope({
      userId: req.user?.id || '',
      clinicId,
      organizationId: req.user?.organizationId,
      role: String(req.user?.role || ''),
      requestedBranchId: req.user?.branchId || req.user?.assignedBranchId || null,
    });
    if (!assertTreatmentPlanScopeResolved(res, branchScope)) return;
    const plans = await prisma.treatmentPlan.findMany({
      where: {
        patient: { clinicId, ...treatmentPlanPatientBranchWhere(branchScope) } as any,
        ...(patientId && { patientId }),
        ...(status && { status: status as any }),
      },
      include: { patient: { select: { firstName: true, lastName: true } } },
      orderBy: { createdAt: 'desc' },
    });

    return res.json({ ok: true, data: plans.map(serializePlan) } satisfies ApiResponse);
  } catch (error) {
    console.error('[CRM] List treatment plans error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось получить планы лечения' } satisfies ApiResponse);
  }
});

crmRouter.post('/treatment-plans', requirePermission('patient.write', 'medical.read', 'medical.write'), async (req: AuthRequest, res) => {
  try {
    const {
      id, patientId, doctorId, title, diagnosis, status, totalBudget, teeth, stages, notes,
    } = req.body as {
      id?: string;
      patientId: string;
      doctorId?: string | null;
      title?: string;
      diagnosis?: string | null;
      status?: string;
      totalBudget?: number | null;
      teeth?: number[];
      stages?: TreatmentPlanItems['stages'];
      notes?: string | null;
    };

    if (!patientId) {
      return res.status(400).json({ ok: false, error: 'patientId обязателен' } satisfies ApiResponse);
    }

    const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { clinicId: true, branchId: true } });
    if (!patient) {
      return res.status(404).json({ ok: false, error: 'Пациент не найден' } satisfies ApiResponse);
    }
    if (!(await assertTreatmentPlanPatientBranchAccess(req, res, patient))) return;
    await assertTreatmentPlanDoctorInClinic(doctorId, patient.clinicId);

    const normalizedStages = enrichStages(stages || []);
    const computedTotal = planTotal(normalizedStages);
    const resolvedBudget = totalBudget ?? (computedTotal > 0 ? computedTotal : null);

    const items = {
      diagnosis: diagnosis ?? null,
      totalBudget: resolvedBudget,
      teeth: collectPlanTeeth(normalizedStages).length ? collectPlanTeeth(normalizedStages) : (teeth || []),
      stages: normalizedStages,
      doctorId: doctorId ?? null,
    } as unknown as Prisma.InputJsonValue;

    if (id) {
      // Verify the existing plan belongs to a patient in the caller's clinic.
      const existingPlan = await prisma.treatmentPlan.findUnique({
        where: { id },
        include: { patient: { select: { clinicId: true, branchId: true } } },
      });
      if (!existingPlan) {
        return res.status(404).json({ ok: false, error: 'План лечения не найден' } satisfies ApiResponse);
      }
      if (existingPlan.patientId !== patientId) {
        return res.status(409).json({ ok: false, error: 'Существующий план нельзя привязать к другому пациенту' } satisfies ApiResponse);
      }
      if (!(await assertTreatmentPlanPatientBranchAccess(req, res, existingPlan.patient))) return;
    }

    const plan = id
      ? await prisma.treatmentPlan.update({
          where: { id },
          data: {
            title: title || undefined,
            status: (status || undefined) as any,
            items,
            price: resolvedBudget ?? undefined,
            notes: notes ?? diagnosis ?? undefined,
            // Set on update too, not only on create: a plan written before the
            // column existed is healed the first time anyone edits it, rather
            // than staying blank until a backfill nobody runs again.
            clinicId: patient.clinicId,
          },
          include: { patient: { select: { firstName: true, lastName: true } } },
        })
      : await prisma.treatmentPlan.create({
          data: {
            id: uid(),
            patientId,
            clinicId: patient.clinicId,
            title: title || 'План лечения',
            status: (status || 'proposed') as any,
            items,
            price: resolvedBudget ?? null,
            notes: notes ?? diagnosis ?? null,
          },
          include: { patient: { select: { firstName: true, lastName: true } } },
        });

    await auditFromReq(req, {
      action: id ? 'treatment_plan.updated' : 'treatment_plan.created',
      entity: 'treatment_plan',
      entityId: plan.id,
      details: { patientId },
    });

    return res.status(201).json({ ok: true, data: serializePlan(plan) } satisfies ApiResponse);
  } catch (error) {
    if (error instanceof TreatmentPlanReferenceError) {
      return res.status(400).json({ ok: false, error: 'План содержит ссылку на запись вне текущей клиники' } satisfies ApiResponse);
    }
    console.error('[CRM] Upsert treatment plan error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось сохранить план лечения' } satisfies ApiResponse);
  }
});

crmRouter.delete('/treatment-plans/:id', requirePermission('patient.write', 'medical.read', 'medical.write'), async (req: AuthRequest, res) => {
  try {
    const { id } = req.params as { id: string };
    const plan = await prisma.treatmentPlan.findUnique({
      where: { id },
      include: { patient: { select: { clinicId: true, branchId: true } } },
    });
    if (!plan) {
      return res.status(404).json({ ok: false, error: 'План не найден' } satisfies ApiResponse);
    }
    if (!(await assertTreatmentPlanPatientBranchAccess(req, res, plan.patient))) return;

    await prisma.treatmentPlan.delete({ where: { id } });
    await auditFromReq(req, {
      action: 'treatment_plan.deleted',
      entity: 'treatment_plan',
      entityId: id,
    });
    return res.json({ ok: true, data: { deleted: true } } satisfies ApiResponse);
  } catch (error) {
    console.error('[CRM] Delete treatment plan error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось удалить план лечения' } satisfies ApiResponse);
  }
});

// ─────────────── Doctor Approval Layer ───────────────
// `medical.manage` rather than `patient.write`: authoring a plan and certifying
// it clinically are different rights. OWNER and DOCTOR hold it; ADMIN does not.

/** Freeze the plan as a named clinician signed it, optionally publishing at once. */
crmRouter.post('/treatment-plans/:id/approve', requirePermission('medical.manage'), async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const plan = await prisma.treatmentPlan.findUnique({
      where: { id },
      include: { patient: { select: { clinicId: true, branchId: true } } },
    });
    if (!plan) {
      return res.status(404).json({ ok: false, error: 'План не найден' } satisfies ApiResponse);
    }
    if (!(await assertTreatmentPlanPatientBranchAccess(req, res, plan.patient))) return;

    const { note, publish, validityDays } = req.body as {
      note?: string;
      publish?: boolean;
      validityDays?: number;
    };

    const release = await planRelease.approveAndRelease({
      planId: id,
      approvedByUserId: req.user!.id,
      approvalNote: note ?? null,
      publish: publish === true,
      validityDays: Number.isFinite(Number(validityDays)) ? Number(validityDays) : undefined,
    });
    await auditFromReq(req, {
      action: 'treatment_plan.approved',
      entity: 'treatment_plan',
      entityId: id,
      details: { releaseId: release.id, published: publish === true },
    });
    return res.json({ ok: true, data: release } satisfies ApiResponse);
  } catch (error) {
    if (error instanceof planRelease.PlanReleaseError) {
      return res
        .status(error.code === 'NOT_FOUND' ? 404 : error.code === 'CONFLICT' ? 409 : 400)
        .json({ ok: false, error: error.message } satisfies ApiResponse);
    }
    console.error('[CRM] Approve treatment plan error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось утвердить план' } satisfies ApiResponse);
  }
});

/** Second gate: the doctor has read the wording and lets the patient see it. */
crmRouter.post('/plan-releases/:releaseId/publish', requirePermission('medical.manage'), async (req: AuthRequest, res) => {
  try {
    const releaseId = String(req.params.releaseId);
    const existing = await prisma.treatmentPlanRelease.findUnique({
        where: { id: releaseId },
        include: { patient: { select: { clinicId: true, branchId: true } } },
      });
    if (!existing) {
      return res.status(404).json({ ok: false, error: 'Публикация не найдена' } satisfies ApiResponse);
    }
    if (!assertSameClinic(req, res, existing.clinicId)) return;
      if (!(await assertTreatmentPlanPatientBranchAccess(req, res, existing.patient))) return;

    const release = await planRelease.publishRelease(releaseId);
    await auditFromReq(req, {
      action: 'treatment_plan.published',
      entity: 'treatment_plan_release',
      entityId: releaseId,
    });
    return res.json({ ok: true, data: release } satisfies ApiResponse);
  } catch (error) {
    if (error instanceof planRelease.PlanReleaseError) {
      return res
        .status(error.code === 'NOT_FOUND' ? 404 : 409)
        .json({ ok: false, error: error.message } satisfies ApiResponse);
    }
    console.error('[CRM] Publish plan release error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось опубликовать план' } satisfies ApiResponse);
  }
});

/** Pull a plan back — the patient loses access on their very next request. */
crmRouter.post('/plan-releases/:releaseId/withdraw', requirePermission('medical.manage'), async (req: AuthRequest, res) => {
  try {
    const releaseId = String(req.params.releaseId);
    const existing = await prisma.treatmentPlanRelease.findUnique({
        where: { id: releaseId },
        include: { patient: { select: { clinicId: true, branchId: true } } },
      });
    if (!existing) {
      return res.status(404).json({ ok: false, error: 'Публикация не найдена' } satisfies ApiResponse);
    }
    if (!assertSameClinic(req, res, existing.clinicId)) return;
      if (!(await assertTreatmentPlanPatientBranchAccess(req, res, existing.patient))) return;

    const { reason } = req.body as { reason?: string };
    const release = await planRelease.withdrawRelease(releaseId, req.user!.id, reason ?? null);
    await auditFromReq(req, {
      action: 'treatment_plan.withdrawn',
      entity: 'treatment_plan_release',
      entityId: releaseId,
      details: { reason: reason ?? null },
    });
    return res.json({ ok: true, data: release } satisfies ApiResponse);
  } catch (error) {
    if (error instanceof planRelease.PlanReleaseError) {
      return res.status(404).json({ ok: false, error: error.message } satisfies ApiResponse);
    }
    console.error('[CRM] Withdraw plan release error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось отозвать публикацию' } satisfies ApiResponse);
  }
});

// ─────────────── Presentation Generator (Phase 5) ───────────────
// The LLM rewrite pass sits between approval and publish: generate a draft,
// review it here, publish it — or leave it a draft and the patient keeps
// seeing the plain deterministic wording.

/** Run the LLM pass over a release's skeleton and store the result as a draft. */
crmRouter.post(
  '/plan-releases/:releaseId/presentation/generate',
  requirePermission('medical.manage'),
  async (req: AuthRequest, res) => {
    try {
      const releaseId = String(req.params.releaseId);
      const existing = await prisma.treatmentPlanRelease.findUnique({
        where: { id: releaseId },
        include: { patient: { select: { clinicId: true, branchId: true } } },
      });
      if (!existing) {
        return res.status(404).json({ ok: false, error: 'Публикация не найдена' } satisfies ApiResponse);
      }
      if (!assertSameClinic(req, res, existing.clinicId)) return;
      if (!(await assertTreatmentPlanPatientBranchAccess(req, res, existing.patient))) return;

      const { locale } = req.body as { locale?: string };
      const row = await presentation.generatePresentation(
        releaseId,
        req.user!.id,
        locale === 'kk' || locale === 'en' ? locale : 'ru',
      );
      return res.json({ ok: true, data: row } satisfies ApiResponse);
    } catch (error) {
      if (error instanceof presentation.PresentationError) {
        return res
          .status(error.code === 'NOT_FOUND' ? 404 : 409)
          .json({ ok: false, error: error.message } satisfies ApiResponse);
      }
      console.error('[CRM] Generate presentation error:', error);
      return res.status(500).json({ ok: false, error: 'Не удалось сгенерировать презентацию' } satisfies ApiResponse);
    }
  },
);

/** The doctor's preview: the current draft or published presentation for a release. */
crmRouter.get(
  '/plan-releases/:releaseId/presentation',
  requirePermission('medical.manage'),
  async (req: AuthRequest, res) => {
    try {
      const releaseId = String(req.params.releaseId);
      const existing = await prisma.treatmentPlanRelease.findUnique({
        where: { id: releaseId },
        include: { patient: { select: { clinicId: true, branchId: true } } },
      });
      if (!existing) {
        return res.status(404).json({ ok: false, error: 'Публикация не найдена' } satisfies ApiResponse);
      }
      if (!assertSameClinic(req, res, existing.clinicId)) return;
      if (!(await assertTreatmentPlanPatientBranchAccess(req, res, existing.patient))) return;

      const locale = req.query.locale === 'kk' || req.query.locale === 'en' ? req.query.locale : 'ru';
      const row = await presentation.getPresentation(releaseId, locale);
      if (!row) {
        return res.status(404).json({ ok: false, error: 'Презентация ещё не сгенерирована' } satisfies ApiResponse);
      }
      return res.json({ ok: true, data: row } satisfies ApiResponse);
    } catch (error) {
      console.error('[CRM] Get presentation error:', error);
      return res.status(500).json({ ok: false, error: 'Не удалось загрузить презентацию' } satisfies ApiResponse);
    }
  },
);

/** A doctor's own rewording of one beat — always saved, tagged `generator: 'doctor'`. */
crmRouter.patch(
  '/presentations/:id/beats/:beatId',
  requirePermission('medical.manage'),
  async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id);
      const beatId = String(req.params.beatId);
      const existing = await prisma.patientPresentation.findUnique({
          where: { id },
          include: { release: { select: { patient: { select: { clinicId: true, branchId: true } } } } },
        });
      if (!existing) {
        return res.status(404).json({ ok: false, error: 'Презентация не найдена' } satisfies ApiResponse);
      }
      if (!assertSameClinic(req, res, existing.clinicId)) return;
      if (!(await assertTreatmentPlanPatientBranchAccess(req, res, existing.release.patient))) return;

      const { say, saySimple } = req.body as { say?: string; saySimple?: string | null };
      if (!say || !say.trim()) {
        return res.status(400).json({ ok: false, error: 'Текст реплики обязателен' } satisfies ApiResponse);
      }

      const row = await presentation.editBeat(id, beatId, { say, saySimple: saySimple ?? null });
      return res.json({ ok: true, data: row } satisfies ApiResponse);
    } catch (error) {
      if (error instanceof presentation.PresentationError) {
        return res
          .status(error.code === 'NOT_FOUND' ? 404 : 409)
          .json({ ok: false, error: error.message } satisfies ApiResponse);
      }
      console.error('[CRM] Edit presentation beat error:', error);
      return res.status(500).json({ ok: false, error: 'Не удалось сохранить правку' } satisfies ApiResponse);
    }
  },
);

/** Publish the reviewed presentation — the patient sees it from this point on. */
crmRouter.post(
  '/presentations/:id/publish',
  requirePermission('medical.manage'),
  async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id);
      const existing = await prisma.patientPresentation.findUnique({
          where: { id },
          include: { release: { select: { patient: { select: { clinicId: true, branchId: true } } } } },
        });
      if (!existing) {
        return res.status(404).json({ ok: false, error: 'Презентация не найдена' } satisfies ApiResponse);
      }
      if (!assertSameClinic(req, res, existing.clinicId)) return;
      if (!(await assertTreatmentPlanPatientBranchAccess(req, res, existing.release.patient))) return;

      const row = await presentation.publishPresentation(id, req.user!.id);
      return res.json({ ok: true, data: row } satisfies ApiResponse);
    } catch (error) {
      if (error instanceof presentation.PresentationError) {
        return res
          .status(error.code === 'NOT_FOUND' ? 404 : 409)
          .json({ ok: false, error: error.message } satisfies ApiResponse);
      }
      console.error('[CRM] Publish presentation error:', error);
      return res.status(500).json({ ok: false, error: 'Не удалось опубликовать презентацию' } satisfies ApiResponse);
    }
  },
);

/**
 * The concierge funnel (Phase 6): how many of this clinic's approved
 * releases made it through each step, ending in a request actually filed
 * from the presentation screen.
 */
crmRouter.get('/presentation-funnel', requirePermission('analytics.read'), async (req: AuthRequest, res) => {
  try {
    const clinicId = requireClinicScope(req, res);
    if (!clinicId) return;
    const branchScope = await resolveTreatmentPlanBranchScope({
      userId: req.user?.id || '',
      clinicId,
      organizationId: req.user?.organizationId,
      role: String(req.user?.role || ''),
      requestedBranchId: req.user?.branchId || req.user?.assignedBranchId || null,
    });
    if (!assertTreatmentPlanScopeResolved(res, branchScope)) return;
    const stages = await planRelease.getPresentationFunnel(
      clinicId,
      branchScope.organizationWide ? null : branchScope.branchIds,
    );
    return res.json({ ok: true, data: stages } satisfies ApiResponse);
  } catch (error) {
    console.error('[CRM] Presentation funnel error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить воронку' } satisfies ApiResponse);
  }
});

/** Version history for one plan, superseded and withdrawn versions included. */
crmRouter.get('/treatment-plans/:id/releases', requireClinicalChartRead, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const plan = await prisma.treatmentPlan.findUnique({
      where: { id },
      include: { patient: { select: { clinicId: true, branchId: true } } },
    });
    if (!plan) {
      return res.status(404).json({ ok: false, error: 'План не найден' } satisfies ApiResponse);
    }
    if (!(await assertTreatmentPlanPatientBranchAccess(req, res, plan.patient))) return;

    const releases = await planRelease.listReleasesForPlan(id);
    return res.json({ ok: true, data: releases } satisfies ApiResponse);
  } catch (error) {
    console.error('[CRM] List plan releases error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось получить версии плана' } satisfies ApiResponse);
  }
});

/** Update a single stage — drives plan workflow (Spec §5.4.7). */
crmRouter.patch('/treatment-plans/:id/stages/:stageId', requirePermission('patient.write', 'medical.read', 'medical.write'), async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;
    const stageId = req.params.stageId as string;
    const { status, cost, title, appointmentId, invoiceId } = req.body as {
      status?: string;
      cost?: number | null;
      title?: string;
      appointmentId?: string;
      invoiceId?: string;
    };

    const plan = await prisma.treatmentPlan.findUnique({
      where: { id },
      include: { patient: { select: { clinicId: true, branchId: true, firstName: true, lastName: true } } },
    });
    if (!plan) {
      return res.status(404).json({ ok: false, error: 'План не найден' } satisfies ApiResponse);
    }
    if (!(await assertTreatmentPlanPatientBranchAccess(req, res, plan.patient))) return;
    await assertTreatmentPlanReferencesInClinic(plan.patient?.clinicId || '', { patientId: plan.patientId, appointmentId, invoiceId });

    const items = normalizePlanItems(plan.items);
    const stages = enrichStages([...items.stages!]);
    const idx = stages.findIndex((s) => s.id === stageId || String(s.sortOrder) === stageId);
    if (idx < 0) {
      return res.status(404).json({ ok: false, error: 'Этап не найден' } satisfies ApiResponse);
    }

    stages[idx] = {
      ...stages[idx],
      ...(status !== undefined && { status }),
      ...(cost !== undefined && { cost }),
      ...(title !== undefined && { title }),
      ...(appointmentId !== undefined && { appointmentId: appointmentId as any }),
      ...(invoiceId !== undefined && { invoiceId: invoiceId as any }),
    };
    stages[idx].cost = stageTotal(stages[idx]);

    const allDone = stages.length > 0 && stages.every((s) => s.status === 'done' || s.status === 'completed');
    const anyActive = stages.some((s) => s.status === 'in_progress' || s.status === 'active');
    const nextPlanStatus = allDone ? 'completed' : anyActive ? 'in_progress' : plan.status;
    const computedTotal = planTotal(stages);

    const updated = await prisma.treatmentPlan.update({
      where: { id },
      data: {
        items: {
          ...items,
          stages,
          totalBudget: computedTotal || items.totalBudget || null,
          teeth: collectPlanTeeth(stages),
        } as unknown as Prisma.InputJsonValue,
        status: nextPlanStatus,
        price: computedTotal || plan.price,
      },
      include: { patient: { select: { firstName: true, lastName: true } } },
    });

    await linkStageReferences(prisma, { planId: id, clinicId: plan.patient?.clinicId, appointmentId, invoiceId });

    await auditFromReq(req, {
      action: 'treatment_plan.stage_updated',
      entity: 'treatment_plan',
      entityId: id,
      details: { stageId, status: status ?? undefined, cost: cost ?? undefined },
    });

    return res.json({ ok: true, data: serializePlan(updated) } satisfies ApiResponse);
  } catch (error) {
    if (error instanceof TreatmentPlanReferenceError) {
      return res.status(400).json({ ok: false, error: 'Этап содержит ссылку на запись вне текущей клиники' } satisfies ApiResponse);
    }
    console.error('[CRM] Patch stage error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось обновить этап' } satisfies ApiResponse);
  }
});
