import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('appointment branch isolation contract', () => {
  const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/appointments/appointments.routes.ts'), 'utf8');

  it('requires appointment.read and applies a role-scoped serializer to schedule reads', () => {
    expect(source).toContain("appointmentsRouter.get('/', requirePermission('appointment.read')");
    expect(source).toContain("appointmentsRouter.get('/conflicts', requirePermission('appointment.read')");
    expect(source).toContain('appointments.map((appointment) => serializeAppointmentForRole(appointment, req.user?.role))');
    expect(source).toContain('conflicts.map((appointment) => serializeAppointmentForRole(appointment, req.user?.role))');
    expect(source).not.toContain('appointments.map(serializeAppointment)');
    expect(source).not.toContain('conflicts.map(serializeAppointment)');
  });

  it('role-scopes all appointment mutation and conflict responses', () => {
    expect(source).toContain('conflicts.map((appointment) => serializeAppointmentForRole(appointment, req.user?.role))');
    expect(source).toContain('scheduleWarnings = conflicts.map((appointment) => serializeAppointmentForRole(appointment, req.user?.role))');
    expect(source).toContain('data: serializeAppointmentForRole(appointment, req.user?.role)');
    expect(source).toContain('appointment: serializeAppointmentForRole(appointment, req.user?.role)');
    expect(source).not.toContain('serializeAppointment(appointment)');
    expect(source).not.toContain('conflicts.map(serializeAppointment)');
  });

  it('requires medical.write before appointment payloads persist diagnosis or tooth identifiers', () => {
    const upsertStart = source.indexOf("appointmentsRouter.post('/',");
    const upsertEnd = source.indexOf("appointmentsRouter.patch('/:id/status'", upsertStart);
    const upsertRoute = source.slice(upsertStart, upsertEnd);
    expect(upsertRoute).toContain('requireClinicalAppointmentWrite(req, res, body)');
    expect(upsertRoute.indexOf('requireClinicalAppointmentWrite(req, res, body)')).toBeLessThan(upsertRoute.indexOf('buildMeta(body'));

    const closeStart = source.indexOf("appointmentsRouter.post('/:id/close'");
    const closeEnd = source.indexOf("appointmentsRouter.delete('/:id'", closeStart);
    const closeRoute = source.slice(closeStart, closeEnd);
    expect(closeRoute).toContain('requireClinicalAppointmentWrite(req, res, body)');
    expect(closeRoute.indexOf('requireClinicalAppointmentWrite(req, res, body)')).toBeLessThan(closeRoute.indexOf('metaFromClosedVisit'));
    expect(source).toContain("permissionsSatisfy(new Set(permissions), 'medical.write')");
  });

  it('resolves branch access from the canonical clinic IAM helper', () => {
    expect(source).toContain("from '../../lib/clinicBranchAccess.js'");
    expect(source).toContain('resolveClinicBranchAccess({');
    expect(source).toContain('requestedBranchId: req.user?.branchId');
    expect(source).toContain("__NO_BRANCH_ACCESS__");
    expect(source).not.toContain("req.user?.branchIds ?? []");
  });

  it('keeps organization-wide access only when no branch is selected', () => {
    expect(source).toContain("if (access.roleScope === 'ORGANIZATION' && !access.branchId) return {};");
    expect(source).toContain("if (access.branchId) return { branchId: access.branchId };");
    expect(source).toContain("if (role === 'SUPERADMIN') return {};");
  });

  it('verifies the selected doctor has membership in the patient branch', () => {
    expect(source).toContain("role: 'DOCTOR'");
    expect(source).toContain('requestedBranchId: patient.branchId');
    expect(source).toContain('if (!doctorHasBranchAccess)');
    expect(source).toContain('Указанный врач не имеет доступа к филиалу пациента');
  });

  it('scopes appointment listing and conflict queries to the resolved branch', () => {
    expect(source).toContain("const where: Record<string, unknown> = { clinicId, ...(await branchScope(req, clinicId)) }");
    expect(source).toContain("where: { clinicId, ...(await branchScope(req, clinicId)), date:");
  });

  it('scopes create, update, close, status and cancel by the same verified branch', () => {
    expect(source).toContain("where: { id, clinicId, ...(await branchScope(req, clinicId)) }");
    expect(source).toContain("where: { id: req.params.id as string, clinicId, ...(await branchScope(req, clinicId)) }");
    expect(source).toContain("clinicId, ...(await branchScope(req, clinicId)), status:");
    expect(source).toContain("branchId }, include: { patient");
  });

  it('does not allow a scoped user to create from a patient outside the active branch', () => {
    expect(source).toContain("where: { id: patientId, clinicId, ...(await branchScope(req, clinicId)) }");
  });

  it('applies branch scope to every appointment read and mutation callsite', () => {
    expect(source.match(/await branchScope\(req, clinicId\)/g)?.length).toBe(9);
    expect(source).not.toContain('...branchScope(req)');
  });
});
