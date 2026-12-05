import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildMedicalLabWorkspaceCacheScope, filterMedicalLabOrdersByQueue, isMedicalLabWorkspaceScope, resolveMedicalLabDefaultQueue, resolveMedicalLabQueueSelection, resolveMedicalLabQueueViews, resolveMedicalLabRoleGuide } from './medicalLabWorkspaceRole';

describe('medical laboratory workspace cache scope', () => {
  it('keeps the same workspace isolated between authenticated users', () => {
    const firstUser = buildMedicalLabWorkspaceCacheScope('user-a', 'org-1', 'lab-1', 'branch-1', 'medical_lab_technician');
    const secondUser = buildMedicalLabWorkspaceCacheScope('user-b', 'org-1', 'lab-1', 'branch-1', 'medical_lab_technician');
    expect(secondUser).not.toBe(firstUser);
  });

  it('keeps organization, branch and role scope in the cache identity', () => {
    const base = buildMedicalLabWorkspaceCacheScope('user-a', 'org-1', 'lab-1', 'branch-1', 'medical_lab_technician');
    expect(buildMedicalLabWorkspaceCacheScope('user-a', 'org-2', 'lab-1', 'branch-1', 'medical_lab_technician')).not.toBe(base);
    expect(buildMedicalLabWorkspaceCacheScope('user-a', 'org-1', 'lab-1', 'branch-2', 'medical_lab_technician')).not.toBe(base);
    expect(buildMedicalLabWorkspaceCacheScope('user-a', 'org-1', 'lab-1', 'branch-1', 'medical_lab_validator')).not.toBe(base);
  });
});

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


describe('medical laboratory role work queues', () => {
  it('uses the same identity-aware filter for validation results and queue badge counts', () => {
    const workspace = readFileSync(
      resolve(process.cwd(), 'src/pages/diagnostics/MedicalLabWorkspace.tsx'),
      'utf8',
    );
    expect(workspace).toContain('filterMedicalLabOrdersByQueue(orders, activeQueue, user?.id)');
    expect(workspace).toContain('filterMedicalLabOrdersByQueue(orders, view, user?.id).length');
  });
  it('partitions medical-lab query cache by authenticated user identity', () => {
    const workspace = readFileSync(
      resolve(process.cwd(), 'src/pages/diagnostics/MedicalLabWorkspace.tsx'),
      'utf8',
    );
    expect(workspace).toContain('const workspaceCacheScope = buildMedicalLabWorkspaceCacheScope(');
    expect(workspace).toContain('    user?.id,');
    const helper = readFileSync(
      resolve(process.cwd(), 'src/lib/medicalLabWorkspaceRole.ts'),
      'utf8',
    );
    expect(helper).toContain('export function buildMedicalLabWorkspaceCacheScope(');
  });

  it('routes reception to intake and hides every unsupported queue', () => {
    const views = resolveMedicalLabQueueViews('medical_lab_reception', ['specimen.collect', 'specimen.receive', 'order.cancel']);
    expect(views.map((view) => view.id)).toEqual(['intake']);
    expect(resolveMedicalLabDefaultQueue('medical_lab_reception', views)?.id).toBe('intake');
  });

  it('gives technicians intake and processing queues with processing as the default', () => {
    const views = resolveMedicalLabQueueViews('medical_lab_technician', [
      'specimen.collect', 'specimen.receive', 'order.process', 'result.write',
    ]);
    expect(views.map((view) => view.id)).toEqual(['intake', 'processing']);
    expect(resolveMedicalLabDefaultQueue('medical_lab_technician', views)?.id).toBe('processing');
  });

  it.each([
    ['medical_lab_quality', ['quality.perform'], 'quality'],
    ['medical_lab_validator', ['result.verify'], 'validation'],
    ['medical_lab_doctor', ['result.interpret'], 'interpretation'],
  ] as const)('keeps %s on its authorized specialist queue', (role, capabilities, expected) => {
    const views = resolveMedicalLabQueueViews(role, capabilities);
    expect(views.map((view) => view.id)).toEqual([expected]);
    expect(resolveMedicalLabDefaultQueue(role, views)?.id).toBe(expected);
  });

  it('gives management an overview plus only the queues supported by its capabilities', () => {
    const views = resolveMedicalLabQueueViews('medical_lab_manager', [
      'specimen.collect', 'specimen.receive', 'order.process', 'order.cancel', 'quality.perform',
    ]);
    expect(views.map((view) => view.id)).toEqual(['all', 'intake', 'processing', 'quality']);
    expect(resolveMedicalLabDefaultQueue('medical_lab_manager', views)?.id).toBe('all');
  });

  it('returns no operational queue to a finance-only identity', () => {
    expect(resolveMedicalLabQueueViews('medical_lab_finance', ['finance.read', 'finance.manage'])).toEqual([]);
    expect(resolveMedicalLabDefaultQueue('medical_lab_finance', [])).toBeNull();
  });

  it('fails closed to the allowed role default for a forged or stale queue deep link', () => {
    const views = resolveMedicalLabQueueViews('medical_lab_validator', ['result.verify']);
    expect(resolveMedicalLabQueueSelection('finance', views, 'validation')?.id).toBe('validation');
    expect(resolveMedicalLabQueueSelection('quality', views, 'validation')?.id).toBe('validation');
  });

  it('separates work awaiting QC from work eligible for independent validation', () => {
    const orders = [
      { id: 'qc-pending', status: 'result_ready', metadata: {} },
      { id: 'qc-passed', status: 'result_ready', metadata: { qualityControl: { decision: 'passed', performedByUserId: 'qc-user' } } },
      { id: 'qc-failed', status: 'result_ready', metadata: { qualityControl: { decision: 'failed', performedByUserId: 'qc-user' } } },
    ];
    const qualityViews = resolveMedicalLabQueueViews('medical_lab_quality', ['quality.perform']);
    const validationViews = resolveMedicalLabQueueViews('medical_lab_validator', ['result.verify']);
    expect(filterMedicalLabOrdersByQueue(orders, qualityViews[0]).map((order) => order.id)).toEqual(['qc-pending']);
    expect(filterMedicalLabOrdersByQueue(orders, validationViews[0]).map((order) => order.id)).toEqual(['qc-passed']);
  });

  it('hides self-QC orders from the independent validation queue', () => {
    const orders = [
      { id: 'other-qc', status: 'result_ready', metadata: { qualityControl: { decision: 'passed', performedByUserId: 'qc-user-2' } } },
      { id: 'self-qc', status: 'result_ready', metadata: { qualityControl: { decision: 'passed', performedByUserId: 'current-user' } } },
    ];
    const views = resolveMedicalLabQueueViews('medical_lab_validator', ['result.verify']);
    expect(filterMedicalLabOrdersByQueue(orders, views[0], 'current-user').map((order) => order.id)).toEqual(['other-qc']);
    expect(filterMedicalLabOrdersByQueue(orders, views[0]).map((order) => order.id)).toEqual(['other-qc', 'self-qc']);
  });

  it('removes already interpreted results from the pending doctor queue', () => {
    const orders = [
      { id: 'pending', status: 'verified', interpretation: null },
      { id: 'completed', status: 'verified', interpretation: 'Reviewed and signed' },
    ];
    const views = resolveMedicalLabQueueViews('medical_lab_doctor', ['result.interpret']);
    expect(filterMedicalLabOrdersByQueue(orders, views[0]).map((order) => order.id)).toEqual(['pending']);
  });

  it('filters intake and processing by persisted workflow statuses and leaves management overview intact', () => {
    const orders = [
      { id: 'a', status: 'ordered' },
      { id: 'b', status: 'sample_collected' },
      { id: 'c', status: 'processing' },
      { id: 'd', status: 'result_ready', metadata: {} },
      { id: 'e', status: 'verified' },
      { id: 'f', status: 'result_ready', metadata: { qualityControl: { decision: 'failed', performedByUserId: 'qc-user' } } },
    ];
    const views = resolveMedicalLabQueueViews('medical_lab_owner', [
      'specimen.collect', 'specimen.receive', 'order.process', 'result.write', 'quality.perform',
    ]);
    expect(filterMedicalLabOrdersByQueue(orders, views.find((view) => view.id === 'intake') || null).map((order) => order.id)).toEqual(['a', 'b']);
    expect(filterMedicalLabOrdersByQueue(orders, views.find((view) => view.id === 'processing') || null).map((order) => order.id)).toEqual(['c', 'f']);
    expect(filterMedicalLabOrdersByQueue(orders, views.find((view) => view.id === 'all') || null)).toEqual(orders);
  });
});
