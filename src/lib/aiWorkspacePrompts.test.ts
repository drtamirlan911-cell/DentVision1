import { describe, expect, it } from 'vitest';
import { getAIWorkspacePrompts } from './aiWorkspacePrompts';

describe('getAIWorkspacePrompts', () => {
  it('keeps clinic doctors focused on clinical work', () => {
    const prompts = getAIWorkspacePrompts({ scopeType: 'CLINIC', roleKey: 'clinic.doctor' });
    expect(prompts).toContain('Найди пациентов, которым нужен контроль после лечения');
    expect(prompts).not.toContain('Покажи новые заказы поставщика');
  });

  it('keeps assistants focused on appointments and handoff', () => {
    expect(getAIWorkspacePrompts({ scopeType: 'CLINIC', roleKey: 'clinic.assistant' }))
      .toContain('Покажи неподтверждённые визиты и напоминания');
  });

  it('keeps clinic finance separate from clinical queues', () => {
    const prompts = getAIWorkspacePrompts({ scopeType: 'CLINIC', roleKey: 'clinic.cashier' });
    expect(prompts[0]).toContain('оплаты');
    expect(prompts.some((prompt) => prompt.includes('пациентов'))).toBe(false);
  });

  it('does not expose clinic-patient starters to radiology staff', () => {
    const prompts = getAIWorkspacePrompts({ scopeType: 'DIAGNOSTIC_CENTER', roleKey: 'radiology_technician' });
    expect(prompts).toContain('Покажи исследования, назначенные мне');
    expect(prompts.some((prompt) => prompt.includes('пациентов'))).toBe(false);
  });

  it('keeps medical-lab technicians focused on specimen processing', () => {
    expect(getAIWorkspacePrompts({ scopeType: 'LABORATORY', roleKey: 'medical_lab_technician' }))
      .toContain('Покажи образцы, назначенные мне');
  });

  it('keeps dental-lab finance and QC prompts specific to that vertical', () => {
    expect(getAIWorkspacePrompts({ scopeType: 'LABORATORY', roleKey: 'dental_lab_finance' })[0])
      .toContain('зуботехнической');
    expect(getAIWorkspacePrompts({ scopeType: 'LABORATORY', roleKey: 'qc_specialist' }))
      .toContain('Найди замечания и повторные изготовления');
  });

  it('keeps suppliers focused on orders and stock, not patient records', () => {
    const prompts = getAIWorkspacePrompts({ scopeType: 'SUPPLIER', roleKey: 'supplier.manager' });
    expect(prompts).toContain('Покажи новые заказы поставщика');
    expect(prompts.some((prompt) => prompt.includes('пациентов'))).toBe(false);
  });

  it('separates lecturer, academy owner and employer workflows', () => {
    expect(getAIWorkspacePrompts({ scopeType: 'LECTURER', roleKey: 'lecturer.owner' })[0]).toContain('мои курсы');
    expect(getAIWorkspacePrompts({ scopeType: 'ACADEMY', roleKey: 'academy.owner' })[0]).toContain('старты');
    expect(getAIWorkspacePrompts({ scopeType: 'EMPLOYER', roleKey: 'employer.recruiter' })[0]).toContain('отклики');
  });

  it('keeps patient and learner workspaces personal', () => {
    expect(getAIWorkspacePrompts({ isPatient: true })[0]).toContain('мои ближайшие записи');
    expect(getAIWorkspacePrompts({ roleKey: 'STUDENT' })[0]).toContain('обучение');
  });

  it('uses safe general starters without an active workspace', () => {
    const prompts = getAIWorkspacePrompts();
    expect(prompts).toContain('Покажи мои задачи и уведомления');
    expect(prompts.some((prompt) => prompt.includes('пациентов'))).toBe(false);
  });
});
