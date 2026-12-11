/**
 * Sync odontogram findings into a CRM treatment-plan draft (no AI required).
 */
import * as api from '@/utils/api'
import {
  buildPlanFromOdontogram,
  summarizeOdontogram,
  type PatientTeeth,
  type PlanRecommendation,
} from '@/lib/odontogram'
import type { TreatmentPlanStage } from '@/lib/treatment-plan'

export const ODONTOGRAM_AUTO_PLAN_NOTE = 'auto:odontogram' as const;

type TreatmentPlanCandidate = {
  id?: unknown;
  title?: unknown;
  status?: unknown;
  notes?: unknown;
};

/**
 * Only a plan explicitly generated from the odontogram may be refreshed by
 * this sync. Falling back to an arbitrary draft could overwrite a clinician's
 * manually authored treatment plan.
 */
export function findOpenOdontogramPlan<T extends TreatmentPlanCandidate>(plans: readonly T[]): T | undefined {
  return plans.find((plan) => {
    const status = String(plan.status || '').toLowerCase();
    return /одонтограмм/i.test(String(plan.title || '')) &&
      plan.notes === ODONTOGRAM_AUTO_PLAN_NOTE &&
      (status === 'draft' || status === 'proposed');
  });
}

export function recommendationsToStages(recs: PlanRecommendation[]): TreatmentPlanStage[] {
  const buckets: { title: string; urgency: PlanRecommendation['urgency'] }[] = [
    { title: 'Срочно', urgency: 'high' },
    { title: 'Терапия', urgency: 'medium' },
    { title: 'Планово', urgency: 'low' },
  ]
  const stages: TreatmentPlanStage[] = []
  let order = 1
  for (const b of buckets) {
    const group = recs.filter((r) => r.urgency === b.urgency)
    if (!group.length) continue
    stages.push({
      id: crypto.randomUUID(),
      title: b.title,
      status: 'pending',
      sortOrder: order++,
      cost: group.reduce((s, r) => s + r.estimatedPrice, 0),
      items: group.map((r) => ({
        id: crypto.randomUUID(),
        serviceId: `odonto-${r.tooth}`,
        serviceName: r.procedure,
        price: r.estimatedPrice,
        teeth: [Number(r.tooth)].filter((n) => Number.isFinite(n)),
        qty: 1,
        // The clinical provenance of this line. The patient presentation may
        // only quote a consequence for a finding the plan really records.
        finding: { status: r.status, urgency: r.urgency },
      })),
      notes: group.map((r) => `Зуб ${r.tooth}: ${r.reason}`).join('; '),
    })
  }
  return stages
}

export async function syncOdontogramToTreatmentPlan(opts: {
  clinicId: string
  patientId: string
  patientName?: string
  teeth: PatientTeeth
}): Promise<{ planId: string; count: number; created: boolean } | null> {
  const { clinicId, patientId, patientName, teeth } = opts
  if (!clinicId || !patientId) return null

  const existing = await api.getTreatmentPlans(clinicId, { patientId })
  const list = Array.isArray(existing) ? existing : []
  const open = findOpenOdontogramPlan(list)
  const recs = buildPlanFromOdontogram(teeth)

  // Remove only the unapproved draft created by this sync when all findings
  // have been cleared. Approved or clinician-authored plans are never touched.
  if (!recs.length) {
    if (open?.id && typeof open.id === 'string') {
      await api.deleteTreatmentPlan(open.id)
    }
    return null
  }

  const stages = recommendationsToStages(recs)
  const totalBudget = recs.reduce((s, r) => s + r.estimatedPrice, 0)
  const teethNums = [...new Set(recs.map((r) => Number(r.tooth)).filter((n) => Number.isFinite(n)))]
  const diagnosis = summarizeOdontogram(teeth, patientName).slice(0, 800)

  const saved = await api.upsertTreatmentPlan({
    id: open?.id,
    clinicId,
    patientId,
    title: open?.title || `План по одонтограмме${patientName ? ` · ${patientName}` : ''}`,
    diagnosis,
    status: open?.status || 'proposed',
    totalBudget,
    teeth: teethNums,
    stages,
    notes: ODONTOGRAM_AUTO_PLAN_NOTE,
  })

  const planId = saved?.id || saved?.data?.id || open?.id
  return { planId, count: recs.length, created: !open?.id }
}
