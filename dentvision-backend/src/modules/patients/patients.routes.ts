import { Router, type NextFunction, type Response } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import prisma from '../../lib/prisma.js';
import { syncTeeth } from './teethStore.js';
import { diffToothMaps, getToothMapForSync, hasOnlyValidFdiToothKeys, hasToothMapUpdate } from './toothAudit.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { resolveUserPermissions } from '../../lib/resolvePermissions.js';
import { requireClinicalChartRead } from '../../middleware/clinicalChartAccess.js';
import { publish, publishGrowthEvent } from '../../lib/events.js';
import { auditFromReq } from '../compliance/audit.service.js';
import { uid, paginate, paginatedResponse, stripHtmlTags } from '../../lib/helpers.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';
import type { Prisma } from '@prisma/client';
import { loadClinicAccess, blockClinicWrites, requireClinicWritable, guardPatientCreate } from '../../middleware/planGate.js';
import { buildPatientIinFields, IinValidationError, type PatientIinFields } from '../../lib/patientIin.js';
import { decryptField, decryptMedicalHistory, encryptMedicalHistory, hmacIin, isClientSuppliedEncryptedMedicalHistory, isStructuredMedicalHistoryRoot } from '../../lib/phi.js';
import { mergePatientMedicalHistory } from './medicalHistoryMerge.js';
import { normalizeIin, iinBirthDate, iinSex } from '../../lib/iin.js';

function safeErrorKind(error: unknown): 'Error' | 'NonError' {
  return error instanceof Error ? 'Error' : 'NonError';
}
import { ensurePatientAssignment, revokePatientAssignment, isAssignmentRole } from '../../lib/patientAssignment.js';
import { isClinicMember } from '../../lib/orgContext.js';
import { reserveIdempotencyKey, completeIdempotencyKey, deleteIdempotencyKey } from '../../lib/idempotency.js';
import { assertPatientBranchBelongsToClinic, canAccessPatientBranch, canManagePatientBranch, getPatientBranchId, getPatientIdsForBranchScope, resolvePatientBranchContext, setPatientBranch } from '../../lib/patientBranchScope.js';
import { resolveUnambiguousWriteBranch } from '../../lib/clinicBranchAccess.js';

export const patientsRouter = Router();
patientsRouter.use(authenticate);
patientsRouter.use(loadClinicAccess);
patientsRouter.use(blockClinicWrites);

function splitName(name?: string, firstName?: string, lastName?: string) {
  if (firstName || lastName) return { firstName: stripHtmlTags(firstName || name || 'Пациент') || 'Пациент', lastName: stripHtmlTags(lastName || '') || '-' };
  const parts = stripHtmlTags(name).split(/\s+/).filter(Boolean);
  if (!parts.length) return { firstName: 'Пациент', lastName: '-' };
  return parts.length === 1 ? { firstName: parts[0], lastName: '-' } : { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

function canReadPatientBalance(permissions: readonly string[]): boolean {
  const grants = new Set(permissions);
  return grants.has('*')
    || grants.has('billing.write')
    || grants.has('billing.delete')
    || grants.has('billing.manage')
    || (grants.has('medical.manage') && grants.has('billing.read'));
}

function serializePatient(p: any, includeBilling = false) {
  const decodedHistory = decryptMedicalHistory(p.medicalHistory);
  const history = (decodedHistory && typeof decodedHistory === 'object' && !Array.isArray(decodedHistory) ? decodedHistory : {}) as Record<string, unknown>;
  const teeth: Record<string, unknown> = {};
  const hasCanonicalTeethMap = Boolean(
    history.teeth && typeof history.teeth === 'object' && !Array.isArray(history.teeth),
  );
  if (hasCanonicalTeethMap) Object.assign(teeth, history.teeth as object);
  // Tooth rows are a legacy fallback only. Once the canonical FDI map exists,
  // stale relational rows must never resurrect a tooth intentionally cleared
  // from the patient's clinical history.
  if (!hasCanonicalTeethMap && Array.isArray(p.teeth)) for (const t of p.teeth) {
    let surfaces: Record<string, string> | undefined;
    if (t.notes) { try { const x = JSON.parse(t.notes); if (x && typeof x === 'object' && x.surfaces) surfaces = x.surfaces; } catch {} }
    const key = String(t.number), existing = teeth[key];
    if (existing && typeof existing === 'object') { const e = existing as Record<string, unknown>; if (!e.status && t.condition) e.status = t.condition; if (!e.surfaces && surfaces) e.surfaces = surfaces; }
    else teeth[key] = { status: t.condition || 'healthy', diagnosis: t.diagnosis, notes: surfaces ? null : t.notes, ...(surfaces ? { surfaces } : {}) };
  }
  return { id:p.id, clinicId:p.clinicId, name:`${p.firstName} ${p.lastName}`.trim(), firstName:p.firstName, lastName:p.lastName, phone:p.phone||'', email:p.email||'', dob:p.birthDate?p.birthDate.toISOString().slice(0,10):'', birthDate:p.birthDate, gender:p.gender||'', address:p.address||'', notes:p.notes||'', iin:decryptField(p.iin??null)||'', noIinReason:p.noIinReason||'', ...(includeBilling ? { prepaidBalance:Number(p.prepaidBalance||0) } : {}), category:(history.category as string)||'regular', source:(history.source as string)||'', allergies:(history.allergies as string)||'', tags:Array.isArray(history.tags)?history.tags:[], teeth, medicalHistory:history, createdAt:p.createdAt, updatedAt:p.updatedAt };
}


async function serializePatientForCaller(p: any, req: AuthRequest) {
  const permissions = await resolveUserPermissions(
    req.user!.id,
    req.user?.organizationId || req.user?.clinicId,
    String(req.user?.role || ''),
  );
  const includeBilling = canReadPatientBalance(permissions);
  return serializePatient(p, includeBilling);
}

function serializePatientList(p: any, includeBilling: boolean) {
  const decodedHistory = decryptMedicalHistory(p.medicalHistory);
  const history = (decodedHistory && typeof decodedHistory === 'object' && !Array.isArray(decodedHistory) ? decodedHistory : {}) as Record<string, unknown>;
  return {
    id: p.id,
    clinicId: p.clinicId,
    name: `${p.firstName} ${p.lastName}`.trim(),
    firstName: p.firstName,
    lastName: p.lastName,
    phone: p.phone || '',
    email: p.email || '',
    dob: p.birthDate ? p.birthDate.toISOString().slice(0, 10) : '',
    birthDate: p.birthDate,
    gender: p.gender || '',
    ...(includeBilling ? { prepaidBalance: Number(p.prepaidBalance || 0) } : {}),
    category: (history.category as string) || 'regular',
    source: (history.source as string) || '',
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

function requirePatientMutationPermission(req: AuthRequest, res: Response, next: NextFunction) {
  const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {};
  const hasClinicalFields = ['medicalHistory', 'allergies', 'teeth', 'notes'].some((key) =>
    Object.prototype.hasOwnProperty.call(body, key),
  );

  // Mutation responses contain the full patient DTO. Require chart read for
  // each mutation; clinical payload changes also need medical.write.
  if (req.method.toUpperCase() === 'POST') {
    return requirePermission('patient.write', 'medical.read', 'medical.write')(req, res, next);
  }
  return hasClinicalFields
    ? requirePermission('patient.write', 'medical.read', 'medical.write')(req, res, next)
    : requirePermission('patient.write', 'medical.read')(req, res, next);
}

async function branchContext(req: AuthRequest, clinicId: string) {
  // Resolve the active tenant, role and selected branch again through canonical
  // IAM. A hydrated token allow-list is useful for display, not a replacement
  // for the domain authorization resolver at each patient-data boundary.
  return resolvePatientBranchContext(
    req.user!.id,
    clinicId,
    String(req.user!.role),
    {
      organizationId: req.user?.organizationId,
      requestedBranchId: req.user?.branchId ?? req.user?.assignedBranchId ?? null,
    },
  );
}

async function scopedPatientWhere(req: AuthRequest, clinicId: string, extra: Prisma.PatientWhereInput = {}): Promise<Prisma.PatientWhereInput> {
  const context=await branchContext(req,clinicId);
  // Organization-wide is still a positive allow-list of active branches.
  // Never turn an empty list into an unrestricted clinic-wide patient query.
  return getScopedWhere(clinicId,context.scope.branchIds,extra);
}

async function getScopedWhere(clinicId: string, branchIds: readonly string[], extra: Prisma.PatientWhereInput): Promise<Prisma.PatientWhereInput> {
  if(!branchIds.length)return {clinicId,id:'__NO_BRANCH_ACCESS__',...extra};
  const ids=await getPatientIdsForBranchScope(clinicId,branchIds);
  return {clinicId,id:{in:ids},...extra};
}

async function loadClinicPatient(req:AuthRequest,res:any){const clinicId=req.user?.clinicId;if(!clinicId){res.status(400).json({ok:false,error:'Клиника не указана'});return null}const p=await prisma.patient.findFirst({where:{id:req.params.id,clinicId},select:{id:true}});if(!p){res.status(404).json({ok:false,error:'Пациент не найден'});return null}const context=await branchContext(req,clinicId);const patientBranchId=await getPatientBranchId(p.id,clinicId);if(!canAccessPatientBranch(context,patientBranchId)){res.status(404).json({ok:false,error:'Пациент не найден'});return null}return{clinicId,patientId:p.id,context,branchId:patientBranchId};}

patientsRouter.get('/', requirePermission('patient.read'), async (req: AuthRequest, res) => {
  try {
    const clinicId=req.user?.clinicId; if(!clinicId) return res.status(400).json({ok:false,error:'Клиника не указана'} satisfies ApiResponse);
    const effectivePermissions = await resolveUserPermissions(req.user!.id, req.user?.organizationId || clinicId, String(req.user?.role || ''));
    const canReadBilling = canReadPatientBalance(effectivePermissions);
    const page=parseInt(req.query.page as string)||1, limit=Math.min(parseInt(req.query.limit as string)||100,500), search=(req.query.search as string)||''; const {skip,take}=paginate(page,limit);
    const iin=normalizeIin(search), iinHash=iin.length===12?hmacIin(iin):null;
    const whereBase:Prisma.PatientWhereInput=iinHash?{iinHash}:search?{OR:[{firstName:{contains:search,mode:'insensitive'}},{lastName:{contains:search,mode:'insensitive'}},{phone:{contains:search,mode:'insensitive'}},{email:{contains:search,mode:'insensitive'}}]}:{};
    const where=await scopedPatientWhere(req,clinicId,whereBase);
    const [rows,total]=await Promise.all([prisma.patient.findMany({where,skip,take,orderBy:{createdAt:'desc'}}),prisma.patient.count({where})]);
    return res.json({ok:true,data:paginatedResponse(rows.map((patient) => serializePatientList(patient, canReadBilling)),total,page,limit)} satisfies ApiResponse);
  } catch(e){console.error('List patients request failed (' + safeErrorKind(e) + ')');return res.status(500).json({ok:false,error:'Ошибка при получении списка пациентов'} satisfies ApiResponse)}
});

// Issue a single-use patient-portal invitation; only the token digest is stored.
patientsRouter.post('/:id/portal-invitation', requirePermission('patient.write'), requireClinicWritable, async (req: AuthRequest, res) => {
  try {
    const scope = await loadClinicPatient(req, res);
    if (!scope) return;
    const patient = await prisma.patient.findFirst({
      where: { id: scope.patientId, clinicId: scope.clinicId, deletedAt: null },
      select: { id: true, userId: true },
    });
    if (!patient) return res.status(404).json({ ok: false, error: 'Пациент не найден' } satisfies ApiResponse);
    if (patient.userId) return res.status(409).json({ ok: false, error: 'Аккаунт пациента уже привязан' } satisfies ApiResponse);

    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 48 * 60 * 60 * 1000);

    await prisma.$transaction(async (tx) => {
      await tx.patientPortalLinkToken.updateMany({
        where: { patientId: patient.id, usedAt: null },
        data: { usedAt: now },
      });
      await tx.patientPortalLinkToken.create({
        data: {
          id: uid(),
          patientId: patient.id,
          createdById: req.user!.id,
          tokenHash,
          expiresAt,
        },
      });
    });

    await auditFromReq(req, {
      action: 'patient.portal_invitation.created',
      entity: 'patient',
      entityId: patient.id,
      details: { branchId: scope.branchId, expiresAt: expiresAt.toISOString() },
    });

    return res.status(201).json({
      ok: true,
      data: { token, expiresAt, clinicId: scope.clinicId },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('Patient portal invitation failed (' + safeErrorKind(error) + ')');
    return res.status(500).json({ ok: false, error: 'Не удалось создать ссылку для пациента' } satisfies ApiResponse);
  }
});

patientsRouter.post('/', requirePatientMutationPermission, guardPatientCreate, async (req: AuthRequest,res) => {
  let idempotencyKey:string|undefined, completed=false;
  try {
    const clinicId=req.user?.clinicId; if(!clinicId) return res.status(400).json({ok:false,error:'Клиника не указана'} satisfies ApiResponse);
    const context=await branchContext(req,clinicId); const body=req.body||{};
    if(body.medicalHistory!==undefined&&isClientSuppliedEncryptedMedicalHistory(body.medicalHistory))return res.status(400).json({ok:false,error:'Передайте медицинскую историю в исходном формате'} satisfies ApiResponse);
    if(body.medicalHistory!==undefined&&body.medicalHistory!==null&&!isStructuredMedicalHistoryRoot(body.medicalHistory))return res.status(400).json({ok:false,error:'Медицинская история должна быть объектом'} satisfies ApiResponse);
    const {firstName,lastName}=splitName(body.name,body.firstName,body.lastName), id=body.id||uid();
    let targetBranchId:string|null=context.branchId;
    if(context.scope.kind==='organization'){
      if(body.branchId!==undefined){
        const requestedBranchId=String(body.branchId);
        if(!canManagePatientBranch(context,requestedBranchId)||!(await assertPatientBranchBelongsToClinic(requestedBranchId,clinicId,req.user!.organizationId || '')))return res.status(400).json({ok:false,error:'Недействующий филиал'} satisfies ApiResponse);
        targetBranchId=requestedBranchId;
      }else{
        // Organization-wide visibility does not imply a default write branch.
        // Require an explicit selection when the active context has no branch.
        targetBranchId = context.branchId && context.scope.branchIds.includes(context.branchId)
          ? context.branchId
          : await resolveUnambiguousWriteBranch(context.scope.branchIds);
      }
    }else if(!targetBranchId)return res.status(403).json({ok:false,error:'Сотруднику не назначен филиал'} satisfies ApiResponse);
    if(!targetBranchId)return res.status(403).json({ok:false,error:'Нет активного филиала для создания пациента'} satisfies ApiResponse);
    if(!body.id){idempotencyKey=req.headers['idempotency-key'] as string|undefined;if(!idempotencyKey)idempotencyKey=`server-${createHash('sha256').update(`${req.user!.id}:${clinicId}:${JSON.stringify(body)}`).digest('hex').slice(0,32)}`;const r=await reserveIdempotencyKey(idempotencyKey);if(r.status==='in_flight')return res.status(409).json({ok:false,error:'Пациент уже создаётся, повторите позже'} satisfies ApiResponse);if(r.status==='exists'){
      // Idempotency keys are global across modules and tenants. A replay must
      // never load a result by ID alone or release a key owned by another scope.
      const prior=await prisma.patient.findFirst({
        where:{id:r.resultId,clinicId},
        include:{teeth:true},
      });
      if(!prior)return res.status(409).json({
        ok:false,
        error:'Ключ идемпотентности уже использован. Повторите запрос с новым ключом.',
        code:'IDEMPOTENCY_KEY_SCOPE_CONFLICT',
      } satisfies ApiResponse);
      const priorBranch=await getPatientBranchId(prior.id,clinicId);
      if(!canAccessPatientBranch(context,priorBranch))return res.status(404).json({ok:false,error:'Пациент не найден'});
      return res.json({ok:true,data:await serializePatientForCaller(prior,req)} satisfies ApiResponse);
    }}
    const existing=body.id?await prisma.patient.findFirst({where:{id:body.id,clinicId}}):null;
    if(existing){
      const existingBranch=await getPatientBranchId(existing.id,clinicId);
      if(!canAccessPatientBranch(context,existingBranch))return res.status(404).json({ok:false,error:'Пациент не найден'});
      if(context.scope.kind==='organization'&&body.branchId!==undefined){
        const requestedBranchId=String(body.branchId);
        if(!canManagePatientBranch(context,requestedBranchId)||!(await assertPatientBranchBelongsToClinic(requestedBranchId,clinicId,req.user!.organizationId || '')))return res.status(400).json({ok:false,error:'Недействующий филиал'} satisfies ApiResponse);
        targetBranchId=requestedBranchId;
      }else targetBranchId=existingBranch;
    }
    // Merge only after the existing row has passed clinic/branch authorization.
    // A partial (e.g. teeth-only) upsert must never erase unrelated medical history.
    const previousHistory = existing ? decryptMedicalHistory(existing.medicalHistory) : null;
    const previousTeeth = previousHistory && typeof previousHistory === 'object' && !Array.isArray(previousHistory)
      ? (previousHistory as Record<string, unknown>).teeth
      : undefined;
    const history = mergePatientMedicalHistory(existing?.medicalHistory, body);
    const toothMapToSync = getToothMapForSync(body, history);
    if (hasToothMapUpdate(body) && !toothMapToSync) {
      return res.status(400).json({ok:false,error:'Карта зубов должна быть объектом'} satisfies ApiResponse);
    }
    if (toothMapToSync && !hasOnlyValidFdiToothKeys(toothMapToSync)) {
      return res.status(400).json({ok:false,error:'Карта содержит недопустимый номер зуба FDI'} satisfies ApiResponse);
    }
    const toothChanges = existing && toothMapToSync
      ? diffToothMaps(previousTeeth, toothMapToSync)
      : [];
    const iinTouched=body.iin!==undefined||body.noIinReason!==undefined; let iinFields:PatientIinFields|undefined;if(!existing||iinTouched)iinFields=await buildPatientIinFields({iin:body.iin,noIinReason:body.noIinReason,clinicId,excludePatientId:existing?.id,birthDate:(body.dob||body.birthDate)??existing?.birthDate??null,gender:body.gender??existing?.gender??null,required:!existing});
    const data={firstName,lastName,phone:body.phone??existing?.phone??null,email:body.email??existing?.email??null,birthDate:(body.dob||body.birthDate)?new Date(body.dob||body.birthDate):existing?.birthDate??null,gender:body.gender??existing?.gender??null,address:body.address??existing?.address??null,notes:body.notes??existing?.notes??null,iin:iinFields?iinFields.iin:(existing as any)?.iin,iinHash:iinFields?.iinHash,noIinReason:iinFields?.noIinReason,medicalHistory:encryptMedicalHistory(history) as Prisma.InputJsonValue};
    let patient: any;
    if (existing) {
      await prisma.$transaction(async (tx) => {
        const updated = await tx.patient.updateMany({
          where: { id: existing.id, clinicId, updatedAt:existing.updatedAt },
          data,
        });
        if (updated.count !== 1) throw new Error('PATIENT_HISTORY_CONFLICT');
        if (toothMapToSync) await syncTeeth(existing.id, toothMapToSync, tx);
      });
      patient = await prisma.patient.findFirst({ where: { id: existing.id, clinicId }, include: { teeth: true } });
      if (!patient) throw new Error('PATIENT_NOT_FOUND_AFTER_UPDATE');
    } else {
      patient = await prisma.patient.create({
        data: { ...data, id, clinicId, iin: iinFields!.iin, iinHash: iinFields!.iinHash, noIinReason: iinFields!.noIinReason },
        include: { teeth: true },
      });
      if (toothMapToSync) await syncTeeth(patient.id, toothMapToSync);
    }
    if (targetBranchId) await setPatientBranch(patient.id, clinicId, targetBranchId);
    const refreshed = await prisma.patient.findUnique({ where: { id: patient.id }, include: { teeth: true } });
    if(!existing){const c=history.complaints??history.chiefComplaint??body.complaints??body.chiefComplaint;publish('patient.created',{clinicId,patientId:patient.id,userId:req.user?.id,hasComplaints:Boolean(c)});const patientCount=await prisma.patient.count({where:{clinicId,deletedAt:null}});if(patientCount===1)publishGrowthEvent({event:'FIRST_PATIENT_CREATED',userId:req.user?.id,clinicId,branchId:targetBranchId??undefined,entityId:patient.id,source:'patients.create'});}else await auditFromReq(req,{action:'patient.updated',entity:'patient',entityId:patient.id,details:{name:`${firstName} ${lastName}`.trim(),branchId:targetBranchId,...(toothChanges.length ? {toothChanges} : {})}});if(idempotencyKey){await completeIdempotencyKey(idempotencyKey,patient.id);completed=true;}return res.status(existing?200:201).json({ok:true,data:await serializePatientForCaller(refreshed!,req)} satisfies ApiResponse);
  }catch(e){if(idempotencyKey&&!completed)await deleteIdempotencyKey(idempotencyKey).catch(()=>undefined);if(e instanceof Error&&e.message==='PATIENT_HISTORY_CONFLICT')return res.status(409).json({ok:false,error:'Данные пациента изменились параллельно. Обновите страницу и повторите.'} satisfies ApiResponse);if(e instanceof Error&&e.message==='PATIENT_HISTORY_LEGACY_SCALAR')return res.status(409).json({ok:false,error:'Старая текстовая медицинская история требует явной нормализации перед изменением.'} satisfies ApiResponse);if(e instanceof IinValidationError)return res.status((e as any).code==='DUPLICATE'?409:400).json({ok:false,error:e.message});console.error('Upsert patient request failed (' + safeErrorKind(e) + ')');return res.status(500).json({ok:false,error:'Ошибка при сохранении пациента'})}
});

patientsRouter.get('/lookup',requirePermission('patient.read'),async(req:AuthRequest,res)=>{try{const clinicId=req.user?.clinicId;if(!clinicId)return res.status(400).json({ok:false,error:'Клиника не указана'} satisfies ApiResponse);const iin=normalizeIin(req.query.iin);if(iin.length!==12)return res.status(400).json({ok:false,error:'ИИН должен состоять из 12 цифр'} satisfies ApiResponse);const hash=hmacIin(iin);const existing=await prisma.patient.findFirst({where:await scopedPatientWhere(req,clinicId,{iinHash:hash,deletedAt:null}),select:{id:true,firstName:true,lastName:true,phone:true}});await auditFromReq(req,{action:'patient.iin_lookup',entity:'patient',entityId:existing?.id||null,details:{found:!!existing}});return res.json({ok:true,data:{derived:{birthDate:iinBirthDate(iin),gender:iinSex(iin)},existing:existing?{id:existing.id,name:`${existing.firstName} ${existing.lastName}`.trim(),phone:existing.phone||''}:null}} satisfies ApiResponse)}catch(e){console.error('Patient IIN lookup failed (' + safeErrorKind(e) + ')');return res.status(500).json({ok:false,error:'Не удалось проверить ИИН'} satisfies ApiResponse)}});

patientsRouter.get('/:id/summary',requireClinicalChartRead,requirePermission('billing.read'),async(req:AuthRequest,res)=>{try{const clinicId=req.user?.clinicId;if(!clinicId)return res.status(400).json({ok:false,error:'Клиника не указана'} satisfies ApiResponse);const s=await loadClinicPatient(req,res);if(!s)return;const p=await prisma.patient.findFirst({where:{id:s.patientId,clinicId},include:{teeth:true}});if(!p)return res.status(404).json({ok:false,error:'Пациент не найден'} satisfies ApiResponse);const now=new Date();const [nextAppt,openPlans,unpaid,paid]=await Promise.all([prisma.appointment.findFirst({where:{patientId:p.id,clinicId,date:{gte:now},status:{notIn:['cancelled','no_show','completed']}},orderBy:[{date:'asc'},{time:'asc'}]}),prisma.treatmentPlan.count({where:{patientId:p.id,status:{in:['draft','proposed','accepted','in_progress','active']}}}),prisma.invoice.aggregate({where:{clinicId,patientId:p.id,status:{in:['pending','unpaid','partial','overdue']}},_sum:{amount:true}}),prisma.invoice.aggregate({where:{clinicId,patientId:p.id,status:'paid'},_sum:{amount:true}})]);return res.json({ok:true,data:{patient:await serializePatientForCaller(p,req),balance:unpaid._sum.amount||0,paidTotal:paid._sum.amount||0,openPlans,nextVisit:nextAppt?{id:nextAppt.id,date:nextAppt.date.toISOString().slice(0,10),time:nextAppt.time,status:nextAppt.status,service:nextAppt.type}:null}} satisfies ApiResponse)}catch(e){console.error('Patient summary request failed (' + safeErrorKind(e) + ')');return res.status(500).json({ok:false,error:'Не удалось получить сводку пациента'} satisfies ApiResponse)}});

patientsRouter.get('/:id',requireClinicalChartRead,async(req:AuthRequest,res)=>{try{const clinicId=req.user?.clinicId;if(!clinicId)return res.status(400).json({ok:false,error:'Клиника не указана'} satisfies ApiResponse);const s=await loadClinicPatient(req,res);if(!s)return;const p=await prisma.patient.findFirst({where:{id:s.patientId,clinicId},include:{visits:{orderBy:{date:'desc'}},appointments:{orderBy:{date:'desc'}},teeth:{orderBy:{number:'asc'}},treatmentPlans:{orderBy:{createdAt:'desc'}},images:{orderBy:{createdAt:'desc'}},documents:{orderBy:{createdAt:'desc'}}}});if(!p)return res.status(404).json({ok:false,error:'Пациент не найден'} satisfies ApiResponse);await auditFromReq(req,{action:'patient.viewed',entity:'patient',entityId:p.id,details:{branchId:s.branchId}});return res.json({ok:true,data:await serializePatientForCaller(p,req)} satisfies ApiResponse)}catch(e){console.error('Get patient request failed (' + safeErrorKind(e) + ')');return res.status(500).json({ok:false,error:'Ошибка при получении пациента'} satisfies ApiResponse)}});

patientsRouter.patch('/:id', requirePatientMutationPermission, requireClinicWritable, async (req: AuthRequest, res) => {
  try {
    const clinicId = req.user?.clinicId;
    if (!clinicId) return res.status(400).json({ ok: false, error: 'Клиника не указана' } satisfies ApiResponse);

    const scope = await loadClinicPatient(req, res);
    if (!scope) return;
    const existing = await prisma.patient.findFirst({ where: { id: scope.patientId, clinicId } });
    if (!existing) return res.status(404).json({ ok: false, error: 'Пациент не найден' } satisfies ApiResponse);

    const body = req.body || {};
    if (body.medicalHistory !== undefined && isClientSuppliedEncryptedMedicalHistory(body.medicalHistory)) {
      return res.status(400).json({ ok: false, error: 'Передайте медицинскую историю в исходном формате' } satisfies ApiResponse);
    }
    if (body.medicalHistory !== undefined && body.medicalHistory !== null && !isStructuredMedicalHistoryRoot(body.medicalHistory)) {
      return res.status(400).json({ ok: false, error: 'Медицинская история должна быть объектом' } satisfies ApiResponse);
    }

    // Validate branch movement before mutating the patient. The branch change,
    // patient update and odontogram mirror then commit or roll back together.
    let targetBranchId: string | null = null;
    if (body.branchId !== undefined && scope.context.scope.kind === 'organization') {
      targetBranchId = String(body.branchId);
      if (!canManagePatientBranch(scope.context, targetBranchId) || !(await assertPatientBranchBelongsToClinic(targetBranchId, clinicId, req.user!.organizationId || ''))) {
        return res.status(400).json({ ok: false, error: 'Недействующий филиал' } satisfies ApiResponse);
      }
    }

    const names = (body.name || body.firstName || body.lastName)
      ? splitName(body.name, body.firstName, body.lastName)
      : { firstName: existing.firstName, lastName: existing.lastName };
    // Use the same merge contract as the collection upsert. In particular,
    // a partial PATCH must not silently replace a legacy scalar history with {}.
    const previousHistory = decryptMedicalHistory(existing.medicalHistory);
    const previousTeeth = previousHistory && typeof previousHistory === 'object' && !Array.isArray(previousHistory)
      ? (previousHistory as Record<string, unknown>).teeth
      : undefined;
    const history = mergePatientMedicalHistory(existing.medicalHistory, body);
    const toothMapToSync = getToothMapForSync(body, history);
    if (hasToothMapUpdate(body) && !toothMapToSync) {
      return res.status(400).json({ ok: false, error: 'Карта зубов должна быть объектом' } satisfies ApiResponse);
    }
    if (toothMapToSync && !hasOnlyValidFdiToothKeys(toothMapToSync)) {
      return res.status(400).json({ ok: false, error: 'Карта содержит недопустимый номер зуба FDI' } satisfies ApiResponse);
    }
    const toothChanges = toothMapToSync ? diffToothMaps(previousTeeth, toothMapToSync) : [];
    const data = {
      firstName: names.firstName,
      lastName: names.lastName,
      ...(body.phone !== undefined ? { phone: body.phone || null } : {}),
      ...(body.email !== undefined ? { email: body.email || null } : {}),
      ...((body.dob || body.birthDate) !== undefined
        ? { birthDate: (body.dob || body.birthDate) ? new Date(body.dob || body.birthDate) : null }
        : {}),
      ...(body.gender !== undefined ? { gender: body.gender || null } : {}),
      ...(body.notes !== undefined ? { notes: body.notes || null } : {}),
      ...(body.address !== undefined ? { address: body.address || null } : {}),
      medicalHistory: encryptMedicalHistory(history) as Prisma.InputJsonValue,
    };

    await prisma.$transaction(async (tx) => {
      const updated = await tx.patient.updateMany({
        where: { id: existing.id, clinicId, updatedAt: existing.updatedAt },
        data,
      });
      if (updated.count !== 1) throw new Error('PATIENT_HISTORY_CONFLICT');
      if (toothMapToSync) await syncTeeth(existing.id, toothMapToSync, tx);
      if (targetBranchId) await setPatientBranch(existing.id, clinicId, targetBranchId, tx);
    });

    const fresh = await prisma.patient.findFirst({
      where: { id: existing.id, clinicId },
      include: { teeth: true },
    });
    if (!fresh) return res.status(404).json({ ok: false, error: 'Пациент не найден' } satisfies ApiResponse);
    await auditFromReq(req, {
      action: 'patient.updated',
      entity: 'patient',
      entityId: fresh.id,
      details: { branchId: targetBranchId ?? scope.branchId, ...(toothChanges.length ? { toothChanges } : {}) },
    });
    return res.json({ ok: true, data: await serializePatientForCaller(fresh, req) } satisfies ApiResponse);
  } catch (error) {
    if (error instanceof Error && error.message === 'PATIENT_HISTORY_CONFLICT') {
      return res.status(409).json({
        ok: false,
        error: 'Данные пациента изменились параллельно. Обновите страницу и повторите.',
      } satisfies ApiResponse);
    }
    if (error instanceof Error && error.message === 'PATIENT_HISTORY_LEGACY_SCALAR') {
      return res.status(409).json({
        ok: false,
        error: 'Старая текстовая медицинская история требует явной нормализации перед изменением.',
      } satisfies ApiResponse);
    }
    console.error('Update patient request failed (' + safeErrorKind(error) + ')');
    return res.status(500).json({ ok: false, error: 'Ошибка при обновлении пациента' } satisfies ApiResponse);
  }
});

patientsRouter.delete('/:id',requirePermission('patient.delete'),requireClinicWritable,async(req:AuthRequest,res)=>{try{const clinicId=req.user?.clinicId;if(!clinicId)return res.status(400).json({ok:false,error:'Клиника не указана'} satisfies ApiResponse);const s=await loadClinicPatient(req,res);if(!s)return;const p=await prisma.patient.findFirst({where:{id:s.patientId,clinicId}});if(!p)return res.status(404).json({ok:false,error:'Пациент не найден'} satisfies ApiResponse);await prisma.patient.delete({where:{id:p.id}});publish('patient.deleted',{clinicId,patientId:p.id,userId:req.user?.id});return res.json({ok:true,data:{id:p.id}} satisfies ApiResponse)}catch(e){console.error('Delete patient request failed (' + safeErrorKind(e) + ')');return res.status(500).json({ok:false,error:'Ошибка при удалении пациента'} satisfies ApiResponse)}});

patientsRouter.get('/:id/odontogram-history',requireClinicalChartRead,async(req:AuthRequest,res)=>{
  try {
    const s=await loadClinicPatient(req,res);
    if(!s)return;
    const rows=await prisma.auditLog.findMany({
      where:{clinicId:s.clinicId,entity:'patient',entityId:s.patientId},
      orderBy:{createdAt:'desc'},
      take:200,
      select:{id:true,details:true,createdAt:true,userId:true},
    });
    const toothRows=rows.flatMap(row=>{
      const details=row.details && typeof row.details === 'object' && !Array.isArray(row.details)
        ? row.details as Record<string,unknown>
        : {};
      const toothChanges=Array.isArray(details.toothChanges) ? details.toothChanges : [];
      return toothChanges.length ? [{id:row.id,details:{toothChanges},createdAt:row.createdAt,userId:row.userId}] : [];
    });
    const actorIds=[...new Set(toothRows.map(row=>row.userId).filter((id):id is string=>Boolean(id)))];
    const actors=actorIds.length?await prisma.user.findMany({
      where:{id:{in:actorIds}},
      select:{id:true,firstName:true,lastName:true},
    }):[];
    const actorNames=new Map(actors.map(actor=>[actor.id,`${actor.firstName} ${actor.lastName}`.trim()]));
    return res.json({ok:true,data:toothRows.map(row=>({...row,userName:row.userId?actorNames.get(row.userId)||row.userId:'Система'}))} satisfies ApiResponse);
  } catch(e) {
    return res.status(500).json({ok:false,error:'Не удалось получить историю зубной карты'} satisfies ApiResponse);
  }
});

patientsRouter.get('/:id/audit',requireClinicalChartRead,requirePermission('audit.read'),async(req:AuthRequest,res)=>{
  try {
    const s=await loadClinicPatient(req,res);
    if(!s)return;
    const limit=Math.min(100,Math.max(1,Number(req.query.limit)||50));
    const rows=await prisma.auditLog.findMany({
      where:{clinicId:s.clinicId,entity:'patient',entityId:s.patientId},
      orderBy:{createdAt:'desc'},
      take:limit,
      select:{id: true, action:true, entity:true, entityId:true, details:true, createdAt:true, userId:true, ip:true},
    });
    const actorIds=[...new Set(rows.map(row=>row.userId).filter((id):id is string=>Boolean(id)))];
    const actors=actorIds.length?await prisma.user.findMany({
      where:{id:{in:actorIds}},
      select:{id:true,firstName:true,lastName:true},
    }):[];
    const actorNames=new Map(actors.map(actor=>[actor.id,`${actor.firstName} ${actor.lastName}`.trim()]));
    return res.json({ok:true,data:rows.map(row=>({...row,userName:row.userId?actorNames.get(row.userId)||row.userId:'Система'}))} satisfies ApiResponse);
  } catch(e) {
    return res.status(500).json({ok:false,error:'Не удалось получить аудит медицинских данных'} satisfies ApiResponse);
  }
});

patientsRouter.get('/:id/history',requireClinicalChartRead,async(req:AuthRequest,res)=>{try{const s=await loadClinicPatient(req,res);if(!s)return;const page=parseInt(req.query.page as string)||1,limit=parseInt(req.query.limit as string)||20,{skip,take}=paginate(page,limit),where={patientId:s.patientId};const [rows,total]=await Promise.all([prisma.visit.findMany({where,skip,take,orderBy:{date:'desc'}}),prisma.visit.count({where})]);return res.json({ok:true,data:paginatedResponse(rows,total,page,limit)} satisfies ApiResponse)}catch(e){return res.status(500).json({ok:false,error:'Ошибка при получении истории визитов'} satisfies ApiResponse)}});

patientsRouter.get('/:id/images',requireClinicalChartRead,async(req:AuthRequest,res)=>{try{const s=await loadClinicPatient(req,res);if(!s)return;const images=await prisma.patientImage.findMany({where:{patientId:s.patientId},orderBy:{createdAt:'desc'}});return res.json({ok:true,data:images} satisfies ApiResponse)}catch(e){return res.status(500).json({ok:false,error:'Ошибка при получении изображений пациента'} satisfies ApiResponse)}});

patientsRouter.get('/:id/treatment-plan',requireClinicalChartRead,async(req:AuthRequest,res)=>{try{const s=await loadClinicPatient(req,res);if(!s)return;return res.json({ok:true,data:await prisma.treatmentPlan.findMany({where:{patientId:s.patientId},orderBy:{createdAt:'desc'}})} satisfies ApiResponse)}catch(e){return res.status(500).json({ok:false,error:'Ошибка при получении планов лечения'} satisfies ApiResponse)}});

patientsRouter.post('/:id/deposit', requirePermission('billing.write'), requireClinicWritable, async (req: AuthRequest, res) => {
  try {
    const scope = await loadClinicPatient(req, res);
    if (!scope) return;
    const amount = Number(req.body?.amount ?? 0);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      return res.status(400).json({ ok: false, error: 'Сумма должна быть положительным целым числом' } satisfies ApiResponse);
    }

    // Use a database-side increment. Reading the current balance and writing
    // an absolute value loses one deposit when two cashiers submit together.
    const updated = await prisma.patient.update({
      where: { id: scope.patientId },
      data: { prepaidBalance: { increment: amount } },
      select: { id: true, prepaidBalance: true },
    });
    const next = Number(updated.prepaidBalance || 0);
    const previousBalance = next - amount;
    await auditFromReq(req, {
      action: 'patient.deposit',
      entity: 'patient',
      entityId: updated.id,
      details: { amount, previousBalance, newBalance: next },
    });
    return res.json({ ok: true, data: { id: updated.id, prepaidBalance: next } } satisfies ApiResponse);
  } catch (error) {
    console.error('Patient deposit request failed (' + safeErrorKind(error) + ')');
    return res.status(500).json({ ok: false, error: 'Не удалось пополнить баланс' } satisfies ApiResponse);
  }
});

async function serializeAssignments(rows:any[]){if(!rows.length)return[];const users=await prisma.user.findMany({where:{id:{in:rows.map(r=>r.userId)}},select:{id:true,firstName:true,lastName:true,role:true,spec:true}});const m=new Map(users.map(u=>[u.id,u]));return rows.map(r=>{const u=m.get(r.userId);return{id:r.id,userId:r.userId,role:r.role,createdAt:r.createdAt,name:u?`${u.firstName} ${u.lastName}`.trim():'Сотрудник удалён',spec:u?.spec||null,systemRole:u?.role||null}})}

patientsRouter.get('/:id/assignments',requirePermission('patient.read'),async(req:AuthRequest,res)=>{try{const s=await loadClinicPatient(req,res);if(!s)return;const rows=await prisma.patientAssignment.findMany({where:{patientId:s.patientId,clinicId:s.clinicId,active:true},orderBy:{createdAt:'asc'},select:{id:true,userId:true,role:true,createdAt:true}});return res.json({ok:true,data:await serializeAssignments(rows)} satisfies ApiResponse)}catch(e){return res.status(500).json({ok:false,error:'Не удалось загрузить ответственных'} satisfies ApiResponse)}});
patientsRouter.post('/:id/assignments',requirePermission('staff.write'),requireClinicWritable,async(req:AuthRequest,res)=>{try{const s=await loadClinicPatient(req,res);if(!s)return;const userId=String(req.body?.userId||''),role=req.body?.role;if(!userId)return res.status(400).json({ok:false,error:'Укажите сотрудника'} satisfies ApiResponse);if(role!==undefined&&!isAssignmentRole(role))return res.status(400).json({ok:false,error:'Неизвестная роль'} satisfies ApiResponse);if(!(await isClinicMember(userId,s.clinicId)))return res.status(400).json({ok:false,error:'Сотрудник не работает в этой клинике'} satisfies ApiResponse);const written=await ensurePatientAssignment({clinicId:s.clinicId,patientId:s.patientId,userId,role});if(!written)return res.status(500).json({ok:false,error:'Не удалось назначить ответственного'} satisfies ApiResponse);await auditFromReq(req,{action:'patient.assignment.added',entity:'patient',entityId:s.patientId,details:{userId,role:role||'treating_doctor'}});const rows=await prisma.patientAssignment.findMany({where:{patientId:s.patientId,clinicId:s.clinicId,active:true},orderBy:{createdAt:'asc'},select:{id:true,userId:true,role:true,createdAt:true}});return res.status(201).json({ok:true,data:await serializeAssignments(rows)} satisfies ApiResponse)}catch(e){return res.status(500).json({ok:false,error:'Не удалось назначить ответственного'} satisfies ApiResponse)}});
patientsRouter.delete('/:id/assignments/:assignmentId',requirePermission('staff.write'),requireClinicWritable,async(req:AuthRequest,res)=>{try{const s=await loadClinicPatient(req,res);if(!s)return;const revoked=await revokePatientAssignment({clinicId:s.clinicId,patientId:s.patientId,assignmentId:req.params.assignmentId});if(!revoked)return res.status(404).json({ok:false,error:'Назначение не найдено'} satisfies ApiResponse);await auditFromReq(req,{action:'patient.assignment.removed',entity:'patient',entityId:s.patientId,details:{assignmentId:req.params.assignmentId}});return res.json({ok:true,data:{id:req.params.assignmentId}} satisfies ApiResponse)}catch(e){return res.status(500).json({ok:false,error:'Не удалось снять ответственного'} satisfies ApiResponse)}});