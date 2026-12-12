import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '@/utils/api'
import { findOpenOdontogramPlan, recommendationsToStages, syncOdontogramToTreatmentPlan } from './odontogram-plan-sync'

vi.mock('@/utils/api', () => ({
  getTreatmentPlans: vi.fn(),
  deleteTreatmentPlan: vi.fn(),
  upsertTreatmentPlan: vi.fn(),
}))

const mockedApi = vi.mocked(api)

beforeEach(() => vi.clearAllMocks())
import type { PlanRecommendation } from './odontogram'

describe('odontogram-plan-sync plan ownership', () => {
  it('does not select or overwrite an unrelated clinician-authored draft', () => {
    const manual = { id: 'manual-1', title: 'План лечения пациента', status: 'draft' };
    expect(findOpenOdontogramPlan([manual])).toBeUndefined();
  });

  it('reuses only an active odontogram-generated plan', () => {
    const manual = { id: 'manual-1', title: 'План лечения пациента', status: 'draft' };
    const generated = { id: 'odonto-1', title: 'План по одонтограмме · Тест', status: 'proposed', notes: 'auto:odontogram' };
    expect(findOpenOdontogramPlan([manual, generated])).toBe(generated);
  });

  it('does not update an approved odontogram plan', () => {
    const approved = { id: 'approved-1', title: 'План по одонтограмме · Тест', status: 'approved', notes: 'auto:odontogram' };
    expect(findOpenOdontogramPlan([approved])).toBeUndefined();
  });

  it('requires the explicit auto-generated marker before selecting a plan', () => {
    const similarlyNamedManual = { id: 'manual-2', title: 'План по одонтограмме', status: 'proposed', notes: 'Врачебный план' };
    expect(findOpenOdontogramPlan([similarlyNamedManual])).toBeUndefined();
  });
  it('does not reopen a completed odontogram plan', () => {
    const completed = { id: 'odonto-1', title: 'План по одонтограмме · Тест', status: 'completed', notes: 'auto:odontogram' };
    expect(findOpenOdontogramPlan([completed])).toBeUndefined();
  });
});

describe('odontogram-plan-sync', () => {
  it('removes only its own empty unapproved draft after findings are cleared', async () => {
    const generatedDraft = {
      id: 'odonto-draft',
      title: 'План по одонтограмме · Тест',
      status: 'proposed',
      notes: 'auto:odontogram',
    };
    mockedApi.getTreatmentPlans.mockResolvedValue([generatedDraft] as any);
    mockedApi.deleteTreatmentPlan.mockResolvedValue({ ok: true } as any);

    const result = await syncOdontogramToTreatmentPlan({
      clinicId: 'clinic-1',
      patientId: 'patient-1',
      teeth: {},
    });

    expect(result).toBeNull();
    expect(mockedApi.deleteTreatmentPlan).toHaveBeenCalledWith('odonto-draft');
    expect(mockedApi.upsertTreatmentPlan).not.toHaveBeenCalled();
  });

  it('does not delete an approved plan when the odontogram has no findings', async () => {
    const approved = {
      id: 'approved-1',
      title: 'План по одонтограмме · Тест',
      status: 'approved',
      notes: 'auto:odontogram',
    };
    mockedApi.getTreatmentPlans.mockResolvedValue([approved] as any);

    const result = await syncOdontogramToTreatmentPlan({
      clinicId: 'clinic-1',
      patientId: 'patient-1',
      teeth: {},
    });

    expect(result).toBeNull();
    expect(mockedApi.deleteTreatmentPlan).not.toHaveBeenCalled();
    expect(mockedApi.upsertTreatmentPlan).not.toHaveBeenCalled();
  });


  it('groups recommendations into urgency stages', () => {
    const recs: PlanRecommendation[] = [
      { tooth: '16', procedure: 'A', urgency: 'high', estimatedPrice: 100, reason: 'r', status: 'root' },
      { tooth: '26', procedure: 'B', urgency: 'medium', estimatedPrice: 50, reason: 'r', status: 'caries' },
      { tooth: '36', procedure: 'C', urgency: 'low', estimatedPrice: 200, reason: 'r', status: 'missing' },
    ]
    const stages = recommendationsToStages(recs)
    expect(stages).toHaveLength(3)
    expect(stages[0].title).toBe('Срочно')
    expect(stages[0].items[0].teeth).toEqual([16])
    expect(stages[1].items[0].price).toBe(50)
    expect(stages[2].cost).toBe(200)
  })

  /**
   * The presentation may only quote a consequence for a finding the plan really
   * records. If the status stops arriving here, the consequences act goes quiet
   * rather than wrong — which is safe but silent, so it is pinned by a test.
   */
  it('carries the tooth status onto the line item, so consequences have provenance', () => {
    const recs: PlanRecommendation[] = [
      { tooth: '16', procedure: 'A', urgency: 'high', estimatedPrice: 100, reason: 'r', status: 'endo_fail' },
    ]
    const [stage] = recommendationsToStages(recs)
    expect(stage.items[0].finding).toEqual({ status: 'endo_fail', urgency: 'high' })
  })
})
