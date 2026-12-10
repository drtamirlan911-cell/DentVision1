import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import prisma from '../../lib/prisma.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { requireClinicalChartRead } from '../../middleware/clinicalChartAccess.js';
import { AuthRequest, ApiResponse } from '../../types/index.js';
import { uid } from '../../lib/helpers.js';
import { auditFromReq } from '../compliance/audit.service.js';
import { loadClinicAccess, blockClinicWrites } from '../../middleware/planGate.js';
import { DENTAL_ICD10_SEED, mapIcd10Row, searchDentalCatalog } from './icd10.catalog.js';
import { persistImagePayload, resolveImageUrls } from '../../lib/imageUrl.js';
import {
  collectPlanTeeth,
  enrichStages,
  normalizePlanItems,
  planTotal,
} from '../../lib/treatmentPlanShape.js';
import { applyToothFindings, normalizeSurfaceFindings } from '../patients/teethStore.js';
import { resolveClinicBranchAccess } from '../../lib/clinicBranchAccess.js';

const medicalRouter = Router();

medicalRouter.use(authenticate);
medicalRouter.use(requirePermission('patient.read'));
medicalRouter.use(loadClinicAccess);
medicalRouter.use(blockClinicWrites);

interface MedicalBranchContext {
  organizationWide: boolean;
  branchId: string | null;
  branchIds: string[];
}

async function resolveMedicalBranchContext(req: AuthRequest): Promise<MedicalBranchContext | null> {
  const user = req.user;
  const clinicId = user?.clinicId;
  if (!user?.id || !clinicId) return null;
  if (String(user.role || '').toUpperCase() === 'SUPERADMIN') {
    return { organizationWide: true, branchId: null, branchIds: [] };
  }

  const access = await resolveClinicBranchAccess({
    userId: user.id,
    clinicId,
    organizationId: user.organizationId,
    role: String(user.role || ''),
    requestedBranchId: user.branchId,
  });
  if (!access) return { organizationWide: false, branchId: null, branchIds: [] };

  return {
    organizationWide: access.roleScope === 'ORGANIZATION' && access.branchId === null,
    branchId: access.branchId,
    branchIds: access.branchId ? [access.branchId] : access.allowedBranchIds,
  };
}

/** Patient relation filter from the active, DB-verified clinic branch context. */
async function patientBranchScope(req: AuthRequest): Promise<Record<string, unknown>> {
  const access = await resolveMedicalBranchContext(req);
  if (access?.organizationWide) return {};
  return access?.branchIds.length
    ? { branchId: { in: access.branchIds } }
    : { branchId: '__NO_BRANCH_ACCESS__' };
}

async function requirePatientAccess(req: AuthRequest, res: any, patientId: string): Promise<boolean> {
  const clinicId = req.user!.clinicId;
  if (!clinicId) {
    res.status(400).json({ ok: false, error: 'Выберите клинику' });
    return false;
  }
  const patient = await prisma.patient.findFirst({
    where: { id: patientId, clinicId, ...(await patientBranchScope(req)) },
    select: { clinicId: true, branchId: true },
  });
  if (!patient) {
    res.status(403).json({ ok: false, error: 'Доступ запрещён' });
    return false;
  }
  return true;
}

/** Verifies that a visit belongs to the current user's clinic. */
async function requireVisitAccess(req: AuthRequest, res: any, visitId: string): Promise<boolean> {
  const clinicId = req.user!.clinicId;
  if (!clinicId) {
    res.status(400).json({ ok: false, error: 'Выберите клинику' });
    return false;
  }
  const visit = await prisma.visit.findUnique({ where: { id: visitId }, include: { patient: { select: { clinicId: true, branchId: true } } } });
  const access = await resolveMedicalBranchContext(req);
  if (!visit || visit.patient?.clinicId !== clinicId || !access
    || (!access.organizationWide && (access.branchIds.length === 0 || !access.branchIds.includes(visit.patient?.branchId || '')))) {
    res.status(403).json({ ok: false, error: 'Доступ запрещён' });
    return false;
  }
  return true;
}

/** Verifies that a treatment plan belongs to the current user's clinic. */
async function requireTreatmentPlanAccess(req: AuthRequest, res: any, planId: string): Promise<boolean> {
  const clinicId = req.user!.clinicId;
  if (!clinicId) {
    res.status(400).json({ ok: false, error: 'Выберите клинику' });
    return false;
  }
  const plan = await prisma.treatmentPlan.findUnique({ where: { id: planId }, include: { patient: { select: { clinicId: true, branchId: true } } } });
  const access = await resolveMedicalBranchContext(req);
  if (!plan || plan.patient?.clinicId !== clinicId || !access
    || (!access.organizationWide && (access.branchIds.length === 0 || !access.branchIds.includes(plan.patient?.branchId || '')))) {
    res.status(403).json({ ok: false, error: 'Доступ запрещён' });
    return false;
  }
  return true;
}

/** Idempotent seed of dental ICD-10 codes when the reference table is empty. */
async function ensureIcd10Seeded() {
  const count = await prisma.iCD10Code.count();
  if (count > 0) return count;
  await prisma.iCD10Code.createMany({
    data: DENTAL_ICD10_SEED,
    skipDuplicates: true,
  });
  return DENTAL_ICD10_SEED.length;
}

medicalRouter.post('/visits', requirePermission('patient.write'), async (req: AuthRequest, res) => {
  try {
    const { patientId, doctorId, diagnosis, complaints, anamnesis, treatment, notes } = req.body;

    if (!patientId || !doctorId) {
      res.status(400).json({ ok: false, error: 'patientId and doctorId are required' });
      return;
    }

    if (!(await requirePatientAccess(req, res, patientId))) return;

    const visit = await prisma.visit.create({
      data: {
        id: uid(),
        patientId,
        doctorId,
        diagnosis: diagnosis || null,
        complaints: complaints || null,
        anamnesis: anamnesis || null,
        treatment: treatment || null,
        notes: notes || null,
      },
    });

    await auditFromReq(req, {
      action: 'visit.created',
      entity: 'visit',
      entityId: visit.id,
      details: { patientId, doctorId },
    });

    res.status(201).json({ ok: true, data: visit });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to create visit' });
  }
});

medicalRouter.patch('/visits/:id', requirePermission('patient.write'), async (req: AuthRequest, res) => {
  try {
    const { id } = req.params as { id: string };
    if (!(await requireVisitAccess(req, res, id))) return;

    const { diagnosis, complaints, anamnesis, treatment, notes, doctorId } = req.body;

    const visit = await prisma.visit.update({
      where: { id },
      data: {
        ...(doctorId !== undefined && { doctorId }),
        ...(diagnosis !== undefined && { diagnosis: diagnosis || null }),
        ...(complaints !== undefined && { complaints: complaints || null }),
        ...(anamnesis !== undefined && { anamnesis: anamnesis || null }),
        ...(treatment !== undefined && { treatment }),
        ...(notes !== undefined && { notes: notes || null }),
      },
    });

    await auditFromReq(req, {
      action: 'visit.updated',
      entity: 'visit',
      entityId: visit.id,
    });

    res.json({ ok: true, data: visit });
  } catch (error) {
    console.error('Update visit error:', error);
    res.status(500).json({ ok: false, error: 'Failed to update visit' });
  }
});

medicalRouter.get('/visits/:patientId', requireClinicalChartRead, requirePermission('patient.read'), async (req: AuthRequest, res) => {
  try {
    const { patientId } = req.params as { patientId: string };
    if (!(await requirePatientAccess(req, res, patientId))) return;

    const visits = await prisma.visit.findMany({
      where: { patientId },
      orderBy: { date: 'desc' },
    });

    res.json({ ok: true, data: visits });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to fetch visits' });
  }
});

// Get all visits for a clinic (for global dashboard load)
medicalRouter.get('/visits', requireClinicalChartRead, requirePermission('patient.read'), async (req: AuthRequest, res) => {
  try {
    const clinicId = req.user!.clinicId;
    if (!clinicId) {
      res.status(403).json({ ok: false, error: 'Доступ запрещён' });
      return;
    }
    const visits = await prisma.visit.findMany({
      where: { patient: { clinicId, ...(await patientBranchScope(req)) } },
      include: {
        patient: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { date: 'desc' },
      take: 100,
    });
    res.json({ ok: true, data: visits });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to fetch visits' });
  }
});

// Alias for frontend compatibility: /api/medical/patients/:patientId/visits
medicalRouter.get('/patients/:patientId/visits', requireClinicalChartRead, requirePermission('patient.read'), async (req: AuthRequest, res) => {
  try {
    const { patientId } = req.params as { patientId: string };
    if (!(await requirePatientAccess(req, res, patientId))) return;

    const visits = await prisma.visit.findMany({
      where: { patientId },
      orderBy: { date: 'desc' },
    });

    res.json({ ok: true, data: visits });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to fetch visits' });
  }
});

medicalRouter.post('/treatment-plan', requirePermission('patient.write'), async (req: AuthRequest, res) => {
  try {
    const { patientId, title, items, price } = req.body;

    if (!patientId || !title) {
      res.status(400).json({ ok: false, error: 'patientId and title are required' });
      return;
    }

    if (!(await requirePatientAccess(req, res, patientId))) return;

    // Normalise instead of storing the request body verbatim: this route used
    // to accept any JSON at all, so a plan written here could not be read back
    // by the CRM, the portal or the printer, all of which expect
    // `items.stages`. `price` is derived rather than trusted from the body for
    // the same reason — a client-supplied total is not the plan's total.
    const normalized = normalizePlanItems(items);
    const stages = enrichStages(normalized.stages);
    const computedTotal = planTotal(stages);
    const plan = await prisma.treatmentPlan.create({
      data: {
        id: uid(),
        patientId,
        // requirePatientAccess above has already established that this patient
        // belongs to the caller's clinic, so this is the patient's clinic.
        clinicId: req.user!.clinicId,
        title,
        items: { ...normalized, stages, teeth: collectPlanTeeth(stages) } as any,
        price: computedTotal || Number(price) || 0,
      },
    });

    await auditFromReq(req, {
      action: 'treatment_plan.created',
      entity: 'treatment_plan',
      entityId: plan.id,
      details: { patientId, title },
    });

    res.status(201).json({ ok: true, data: plan });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to create treatment plan' });
  }
});

medicalRouter.patch('/treatment-plan/:id', requirePermission('patient.write'), async (req: AuthRequest, res) => {
  try {
    const { id } = req.params as { id: string };
    if (!(await requireTreatmentPlanAccess(req, res, id))) return;

    const { title, items, price, status } = req.body;

    let normalizedItems: Prisma.InputJsonValue | undefined;
    let derivedPrice: number | undefined;
    if (items !== undefined) {
      const normalized = normalizePlanItems(items);
      const stages = enrichStages(normalized.stages);
      normalizedItems = {
        ...normalized,
        stages,
        teeth: collectPlanTeeth(stages),
      } as unknown as Prisma.InputJsonValue;
      derivedPrice = planTotal(stages) || undefined;
    }

    const plan = await prisma.treatmentPlan.update({
      where: { id },
      data: {
        ...(title !== undefined && { title }),
        ...(normalizedItems !== undefined && { items: normalizedItems }),
        ...((derivedPrice ?? price) !== undefined && { price: derivedPrice ?? Number(price) }),
        ...(status !== undefined && { status }),
      },
    });

    await auditFromReq(req, {
      action: 'treatment_plan.updated',
      entity: 'treatment_plan',
      entityId: plan.id,
    });

    res.json({ ok: true, data: plan });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to update treatment plan' });
  }
});

medicalRouter.get('/treatment-plan/:patientId', requireClinicalChartRead, requirePermission('patient.read'), async (req: AuthRequest, res) => {
  try {
    const { patientId } = req.params as { patientId: string };
    if (!(await requirePatientAccess(req, res, patientId))) return;

    const plans = await prisma.treatmentPlan.findMany({
      where: { patientId },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ ok: true, data: plans });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to fetch treatment plans' });
  }
});

medicalRouter.post('/teeth', requirePermission('patient.write'), async (req: AuthRequest, res) => {
  try {
    const { patientId, number, condition, diagnosis, notes } = req.body;

    if (!patientId || number === undefined) {
      res.status(400).json({ ok: false, error: 'patientId and number are required' });
      return;
    }

    if (!(await requirePatientAccess(req, res, patientId))) return;

    const tooth = await prisma.tooth.upsert({
      where: {
        patientId_number: { patientId, number },
      },
      update: {
        condition: condition || null,
        diagnosis: diagnosis || null,
        notes: notes || null,
      },
      create: {
        id: uid(),
        patientId,
        number,
        condition: condition || null,
        diagnosis: diagnosis || null,
        notes: notes || null,
      },
    });

    await auditFromReq(req, {
      action: 'tooth.upserted',
      entity: 'tooth',
      entityId: tooth.id,
      details: { patientId, number },
    });

    res.status(201).json({ ok: true, data: tooth });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to upsert tooth record' });
  }
});

medicalRouter.get('/teeth/:patientId', requireClinicalChartRead, requirePermission('patient.read'), async (req: AuthRequest, res) => {
  try {
    const { patientId } = req.params as { patientId: string };
    if (!(await requirePatientAccess(req, res, patientId))) return;

    const teeth = await prisma.tooth.findMany({
      where: { patientId },
      orderBy: { number: 'asc' },
    });

    res.json({ ok: true, data: teeth });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to fetch dental chart' });
  }
});

/**
 * Правка одонтограммы по поверхностям (M/O/D/B/L) с телефона.
 *
 * Раньше пишущей ручки под это не было вовсе — единственный путь записи по
 * поверхностям на вебе шёл через `PATCH /patients/:id` с целиком
 * пересобранной картой зубов на клиенте, а на телефоне полной карты в сыром
 * виде нет. Здесь та же логика слияния, что уже держит `applyToothFindings`
 * для находок ИИ: сервер сам читает текущие поверхности зуба и добавляет к
 * ним только тронутые — остальные и другие зубы не трогает, поэтому правка
 * одним касанием не может затереть запись, сделанную у кресла.
 */
medicalRouter.post('/teeth/findings', requirePermission('medical.write'), async (req: AuthRequest, res) => {
  try {
    const { patientId } = req.body as { patientId?: string };
    if (!patientId) {
      res.status(400).json({ ok: false, error: 'patientId is required' });
      return;
    }
    if (!(await requirePatientAccess(req, res, patientId))) return;

    const findings = normalizeSurfaceFindings((req.body as { findings?: unknown }).findings);
    if (findings.length === 0) {
      res.status(400).json({ ok: false, error: 'Нет пригодных находок: проверьте номер зуба, поверхность и статус' });
      return;
    }

    const clinicId = req.user!.clinicId!;
    const changes = await applyToothFindings(patientId, clinicId, findings);

    await auditFromReq(req, {
      action: 'tooth.surface_findings_applied',
      entity: 'tooth',
      entityId: patientId,
      details: { patientId, changes },
    });

    res.json({ ok: true, data: changes });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to apply tooth findings' });
  }
});

medicalRouter.post('/images', requireClinicalChartRead, requirePermission('patient.write'), async (req: AuthRequest, res) => {
  try {
    const { patientId, type, url, metadata } = req.body;

    if (!patientId || !type || !url) {
      res.status(400).json({ ok: false, error: 'patientId, type, and url are required' });
      return;
    }

    const validTypes = ['PHOTO', 'X_RAY', 'CBCT', 'DICOM', 'SCAN'];
    if (!validTypes.includes(type)) {
      res.status(400).json({ ok: false, error: `type must be one of: ${validTypes.join(', ')}` });
      return;
    }

    if (!(await requirePatientAccess(req, res, patientId))) return;

    // The CRM sends a base64 data URI. Whole radiographs used to be written
    // straight into this column; new ones go to object storage. Existing rows
    // are deliberately left alone — see lib/imageUrl.ts.
    const storedUrl = await persistImagePayload(url, `patients/${patientId}/images`);

    const image = await prisma.patientImage.create({
      data: {
        id: uid(),
        patientId,
        type,
        url: storedUrl,
        metadata: metadata || undefined,
      },
    });

    await auditFromReq(req, {
      action: 'patient_image.created',
      entity: 'patient_image',
      entityId: image.id,
      details: { patientId, type },
    });

    res.status(201).json({ ok: true, data: image });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to record patient image' });
  }
});

medicalRouter.get('/images/:patientId', requireClinicalChartRead, requirePermission('patient.read'), async (req: AuthRequest, res) => {
  try {
    const { patientId } = req.params as { patientId: string };
    if (!(await requirePatientAccess(req, res, patientId))) return;

    const images = await prisma.patientImage.findMany({
      where: { patientId },
      orderBy: { createdAt: 'desc' },
    });

    // Storage keys are unusable by an <img>: anything uploaded through
    // /api/files/upload landed here as `s3://…` and silently failed to render.
    res.json({ ok: true, data: await resolveImageUrls(images) });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to fetch patient images' });
  }
});

medicalRouter.delete('/images/:id', requireClinicalChartRead, requirePermission('patient.write'), async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;
    const image = await prisma.patientImage.findUnique({
      where: { id },
      include: { patient: { select: { clinicId: true, branchId: true } } },
    });
    if (!image) {
      return res.status(404).json({ ok: false, error: 'Изображение не найдено' });
    }
    // Image deletion is a clinical write and must follow the same active
    // patient/branch authorization as every other card-level operation.
    if (!image.patient || !(await requirePatientAccess(req, res, image.patientId))) return;
    await prisma.patientImage.delete({ where: { id } });
    await auditFromReq(req, {
      action: 'patient_image.deleted',
      entity: 'patient_image',
      entityId: id,
    });
    return res.json({ ok: true, data: { deleted: true, id } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to delete patient image';
    return res.status(500).json({ ok: false, error: message });
  }
});

medicalRouter.get('/icd10', async (req: AuthRequest, res) => {
  try {
    const rawQ = req.query.q ?? req.query.search;
    const q = typeof rawQ === 'string' ? rawQ.trim() : '';

    try {
      await ensureIcd10Seeded();
    } catch (seedErr) {
      console.warn('[icd10] seed skipped:', seedErr);
    }

    let rows: Array<{ code: string; description: string; category: string | null }> = [];
    try {
      rows = await prisma.iCD10Code.findMany({
        where: q
          ? {
              OR: [
                { code: { contains: q, mode: 'insensitive' } },
                { description: { contains: q, mode: 'insensitive' } },
                { category: { contains: q, mode: 'insensitive' } },
              ],
            }
          : undefined,
        orderBy: { code: 'asc' },
        take: q ? 50 : 300,
      });
    } catch (dbErr) {
      console.warn('[icd10] db read failed, using built-in catalog:', dbErr);
    }

    // Empty DB / failed query → still show the built-in dental catalog.
    const data =
      rows.length > 0
        ? rows.map(mapIcd10Row)
        : searchDentalCatalog(q || undefined, q ? 50 : 300);

    return res.json({ ok: true, data });
  } catch (error) {
    console.error('[icd10]', error);
    // Last resort: never leave the CRM page blank.
    return res.json({ ok: true, data: searchDentalCatalog(undefined, 300) });
  }
});

export { medicalRouter };
