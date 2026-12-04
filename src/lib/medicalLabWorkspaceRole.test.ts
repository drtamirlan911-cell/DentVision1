import { describe, expect, it } from 'vitest';
import { isMedicalLabWorkspaceScope, resolveMedicalLabRoleGuide } from './medicalLabWorkspaceRole';

describe('medical laboratory workspace role guide', () => {
  it.each(['LABORATORY', 'MEDICAL_LAB', 'MEDICAL_LABORATORY'])('recognizes %s as a medical-lab scope', (scope) => {
    expect(isMedicalLabWorkspaceScope(scope)).toBe(true);
  });

  it.each(['DENTAL_LAB', 'DENTAL_LABORATORY', 'DIAGNOSTIC_CENTER', 'CLINIC', null])('does not treat %s as a medical-lab scope', (scope) => {
    expect(isMedicalLabWorkspaceScope(scope)).toBe(false);
  });

  it('gives the medical laboratory owner a distinct management route', () => {
    const guide = resolveMedicalLabRoleGuide('medical_lab_owner', true);
    expect(guide.kind).toBe('management');
    expect(guide.role).toBe('Владелец медицинской лаборатории');
    expect(guide.heading).toContain('Управляйте работой');
    expect(guide.steps[2]).toContain('счета и выплаты');
  });

  it('does not promise financial actions to a management role without finance access', () => {
    const guide = resolveMedicalLabRoleGuide('medical_lab_manager', false);
    expect(guide.kind).toBe('management');
    expect(guide.steps[2]).toContain('передачу на верификацию');
  });

  it('gives the laboratory doctor a clinical interpretation route distinct from validation and QC', () => {
    const guide = resolveMedicalLabRoleGuide('medical_lab_doctor');
    expect(guide.kind).toBe('interpretation');
    expect(guide.role).toBe('Врач лаборатории');
    expect(guide.heading).toContain('Интерпретируйте результаты');
  });

  it('gives the validator and quality specialist separate responsibilities', () => {
    const validator = resolveMedicalLabRoleGuide('medical_lab_validator');
    const quality = resolveMedicalLabRoleGuide('medical_lab_quality');
    expect(validator.kind).toBe('validation');
    expect(validator.role).toBe('Валидатор результатов');
    expect(quality.kind).toBe('quality');
    expect(quality.role).toBe('Специалист по качеству');
  });

  it('keeps specialist guidance role-specific', () => {
    expect(resolveMedicalLabRoleGuide('medical_lab_technician').kind).toBe('technician');
    expect(resolveMedicalLabRoleGuide('medical_lab_reception').kind).toBe('reception');
    expect(resolveMedicalLabRoleGuide('medical_lab_validator').kind).toBe('validation');
    expect(resolveMedicalLabRoleGuide('medical_lab_finance').kind).toBe('finance');
  });
});
