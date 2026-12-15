import { Router } from 'express';
import prisma from '../../lib/prisma.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { writeAuditLog } from '../compliance/audit.service.js';
import { resolveClinicBranchAccess } from '../../lib/clinicBranchAccess.js';
import type { AuthRequest } from '../../types/index.js';
import type { ApiResponse } from '../../types/index.js';

const auditRouter = Router();

auditRouter.use(authenticate);
auditRouter.use(requirePermission('audit.read'));

auditRouter.get('/', async (req: AuthRequest, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50));
    const skip = (page - 1) * limit;

    const actionFilter = req.query.action as string | undefined;
    const entityFilter = req.query.entity as string | undefined;

    // Fail-closed tenant policy:
    // - clinic users see only their active clinic scope;
    // - partner workspaces see only their active organization scope;
    // - PLATFORM_OWNER sees only explicitly classified platform events;
    // - SUPERADMIN can investigate across tenants.
    const isSuperAdmin = req.user!.role === 'SUPERADMIN';
    const isPlatformOwner = req.user!.role === 'PLATFORM_OWNER';
    const clinicId = req.user!.clinicId;
    const organizationId = req.user!.organizationId;
    if (!clinicId && !organizationId && !isSuperAdmin && !isPlatformOwner) {
      return res.status(403).json({ ok: false, error: 'Активный рабочий контекст не определён' });
    }

    const where: Record<string, unknown> = {};
    if (clinicId) {
      where.scopeType = 'CLINIC';
      where.scopeId = clinicId;
    } else if (organizationId && !isPlatformOwner) {
      where.scopeType = 'ORGANIZATION';
      where.scopeId = organizationId;
    } else if (isPlatformOwner) {
      where.scopeType = 'PLATFORM';
      where.scopeId = 'platform';
    }
    if (actionFilter) {
      where.action = { contains: actionFilter, mode: 'insensitive' };
    }
    if (entityFilter) {
      where.entity = { contains: entityFilter, mode: 'insensitive' };
    }

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.auditLog.count({ where }),
    ]);

    const userIds = [...new Set(logs.map((l) => l.userId).filter(Boolean))] as string[];
    const users = userIds.length
      ? await prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, firstName: true, lastName: true, email: true },
        })
      : [];
    const userMap = new Map(
      users.map((u) => [
        u.id,
        `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email || u.id,
      ]),
    );

    const data = logs.map((l) => ({
      ...l,
      userName: (l.userId && userMap.get(l.userId)) || l.userId || null,
      user_name: (l.userId && userMap.get(l.userId)) || l.userId || null,
      entityType: l.entity,
      entity_type: l.entity,
      entity_id: l.entityId,
      created_at: l.createdAt,
      ipAddress: l.ip,
    }));

    const pagination = { page, limit, total, pages: Math.ceil(total / limit) };
    // Preserve the array contract for existing clients. The owner audit UI
    // opts into the envelope so it can paginate the complete platform ledger.
    if (req.query.withPagination === 'true') {
      return res.json({ ok: true, data: { logs: data, pagination } });
    }
    return res.json({ ok: true, data, pagination });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Внутренняя ошибка сервера';
    return res.status(500).json({ ok: false, error: message });
  }
});

auditRouter.post('/backup', requirePermission('backup.read'), async (req: AuthRequest, res) => {
  try {
    // A platform administrator may select a clinic explicitly. Tenant users
    // are always bound to the authenticated active clinic, never request.body.
    const isSuper = req.user?.role === 'SUPERADMIN';
    const requestedClinicId = typeof req.body?.clinicId === 'string' ? req.body.clinicId.trim() : '';
    const clinicId = isSuper
      ? (requestedClinicId || String(req.user!.clinicId || '').trim())
      : String(req.user!.clinicId || '').trim();
    if (!clinicId) {
      return res.status(400).json({ ok: false, error: 'Клиника не определена. Выберите активную клинику.' });
    }

    // A backup is an organization-level export. Resolve the current role and
    // active branch allow-list from IAM; stale JWT/profile claims are not proof.
    let allowedBranchIds: string[] | null = null;
    if (!isSuper) {
      const access = await resolveClinicBranchAccess({
        userId: req.user!.id,
        clinicId,
        organizationId: req.user!.organizationId,
        role: String(req.user!.role || ''),
        requestedBranchId: null,
      });
      if (!access || access.roleScope !== 'ORGANIZATION' || access.allowedBranchIds.length === 0) {
        return res.status(403).json({ ok: false, error: 'Экспорт резервной копии доступен только владельцу организации с активными филиалами.' });
      }
      allowedBranchIds = access.allowedBranchIds;
    }

    const patientWhere = allowedBranchIds
      ? { clinicId, branchId: { in: allowedBranchIds } }
      : { clinicId };

    const [clinic, members, patients, totalPatientRecords] = await Promise.all([
      prisma.clinic.findUnique({
        where: { id: clinicId },
        // Never export opaque integration/config JSON which may contain credentials.
        select: {
          id: true, name: true, city: true, address: true, phone: true,
          logo: true, plan: true, active: true, createdAt: true, updatedAt: true,
        },
      }),
      prisma.clinicMember.findMany({ where: { clinicId }, include: { user: true } }),
      prisma.patient.findMany({ where: patientWhere }),
      prisma.patient.count({ where: { clinicId } }),
    ]);
    if (!clinic) {
      return res.status(404).json({ ok: false, error: 'Клиника не найдена' });
    }

    const patientIds = patients.map((patient) => patient.id);
    const branchWhere = allowedBranchIds ? { in: allowedBranchIds } : undefined;
    const appointmentWhere = allowedBranchIds
      ? { clinicId, OR: [{ branchId: branchWhere }, { branchId: null, patientId: { in: patientIds } }] }
      : { clinicId };
    const patientRelationWhere = allowedBranchIds
      ? { patientId: { in: patientIds } }
      : { patient: { clinicId } };
    // Document has no branch column. For tenant exports include only documents
    // linked to a patient already proven to be in an active allowed branch.
    // Clinic-wide/unlinked documents stay out until their branch provenance is explicit.
    const documentWhere = allowedBranchIds
      ? {
        OR: [
          { clinicId, patientId: { in: patientIds } },
          { clinicId: null, patientId: { in: patientIds } },
        ],
      }
      : { OR: [{ clinicId }, { patient: { clinicId } }] };
    const invoiceWhere = allowedBranchIds
      ? { clinicId, OR: [{ branchId: branchWhere }, { branchId: null, patientId: { in: patientIds } }] }
      : { clinicId };
    const labOrderWhere = allowedBranchIds
      ? { clinicId, OR: [{ branchId: branchWhere }, { branchId: null, patientId: { in: patientIds } }] }
      : { clinicId };

    const [
      appointments,
      visits,
      teeth,
      treatmentPlans,
      patientImages,
      documents,
      invoices,
      inventory,
      labOrders,
      orders,
      auditLogs,
    ] = await Promise.all([
      prisma.appointment.findMany({ where: appointmentWhere }),
      prisma.visit.findMany({ where: patientRelationWhere }),
      prisma.tooth.findMany({ where: patientRelationWhere }),
      prisma.treatmentPlan.findMany({ where: patientRelationWhere }),
      prisma.patientImage.findMany({ where: patientRelationWhere }),
      prisma.document.findMany({ where: documentWhere }),
      prisma.invoice.findMany({ where: invoiceWhere }),
      prisma.inventoryItem.findMany({
        where: allowedBranchIds ? { clinicId, branchId: branchWhere } : { clinicId },
      }),
      prisma.labOrder.findMany({ where: labOrderWhere }),
      // Order and AuditLog have no branch key. Do not infer active-branch
      // ownership from clinicId alone; only platform administrators can export them.
      allowedBranchIds
        ? Promise.resolve([])
        : prisma.order.findMany({ where: { clinicId } }),
      allowedBranchIds
        ? Promise.resolve([])
        : prisma.auditLog.findMany({ where: { clinicId } }),
    ]);

    const excludedRecords = allowedBranchIds
      ? await (async () => {
        const [
          totalAppointments,
          totalVisits,
          totalTeeth,
          totalTreatmentPlans,
          totalPatientImages,
          totalDocuments,
          totalInvoices,
          totalInventory,
          totalLabOrders,
          totalOrders,
          totalAuditLogs,
        ] = await Promise.all([
          prisma.appointment.count({ where: { clinicId } }),
          prisma.visit.count({ where: { patient: { clinicId } } }),
          prisma.tooth.count({ where: { patient: { clinicId } } }),
          prisma.treatmentPlan.count({ where: { patient: { clinicId } } }),
          prisma.patientImage.count({ where: { patient: { clinicId } } }),
          prisma.document.count({ where: { OR: [{ clinicId }, { patient: { clinicId } }] } }),
          prisma.invoice.count({ where: { clinicId } }),
          prisma.inventoryItem.count({ where: { clinicId } }),
          prisma.labOrder.count({ where: { clinicId } }),
          prisma.order.count({ where: { clinicId } }),
          prisma.auditLog.count({ where: { clinicId } }),
        ]);
        return {
          patients: Math.max(0, totalPatientRecords - patients.length),
          appointments: Math.max(0, totalAppointments - appointments.length),
          visits: Math.max(0, totalVisits - visits.length),
          teeth: Math.max(0, totalTeeth - teeth.length),
          treatmentPlans: Math.max(0, totalTreatmentPlans - treatmentPlans.length),
          patientImages: Math.max(0, totalPatientImages - patientImages.length),
          documents: Math.max(0, totalDocuments - documents.length),
          invoices: Math.max(0, totalInvoices - invoices.length),
          inventory: Math.max(0, totalInventory - inventory.length),
          labOrders: Math.max(0, totalLabOrders - labOrders.length),
          orders: Math.max(0, totalOrders - orders.length),
          auditLogs: Math.max(0, totalAuditLogs - auditLogs.length),
        };
      })()
      : {
        patients: 0, appointments: 0, visits: 0, teeth: 0, treatmentPlans: 0,
        patientImages: 0, documents: 0, invoices: 0, inventory: 0, labOrders: 0,
        orders: 0, auditLogs: 0,
      };
    const hasExcludedRecords = Object.values(excludedRecords).some((count) => count > 0);

    const backup = {
      metadata: {
        format: 'DentVisionClinicBackup',
        version: 1,
        exportedAt: new Date().toISOString(),
        clinicId,
        scope: isSuper ? 'PLATFORM_ADMIN' : 'ACTIVE_ORGANIZATION_BRANCHES',
        branchIds: allowedBranchIds,
        tables: 14,
        records: [
          members, patients, appointments, visits, teeth, treatmentPlans,
          patientImages, documents, invoices, inventory, labOrders, orders, auditLogs,
        ].reduce((sum, rows) => sum + rows.length, 1),
        excludedPatientRecords: excludedRecords.patients,
        excludedRecords,
        omittedConfiguration: ['clinic.settings', 'branch.settings'],
      },
      clinicId,
      clinic,
      members: members.map((m) => ({
        id: m.id,
        role: m.role,
        joinedAt: m.joinedAt,
        user: m.user ? {
          id: m.user.id,
          email: m.user.email,
          firstName: m.user.firstName,
          lastName: m.user.lastName,
          role: m.user.role,
          phone: m.user.phone,
          spec: m.user.spec,
        } : null,
      })),
      patients,
      appointments,
      visits,
      teeth,
      treatmentPlans,
      patientImages,
      documents,
      invoices,
      inventory,
      labOrders,
      orders,
      auditLogs,
      warnings: [
        ...(hasExcludedRecords
          ? ['Часть данных исключена, поскольку не относится к активным разрешённым филиалам или не имеет подтверждённого филиала. Сверьте metadata.excludedRecords перед использованием выгрузки как полного архива.']
          : []),
        'Непривязанные к филиалу документы, заказы и audit logs не включены в tenant-экспорт; clinic.settings и branch.settings исключены из-за отсутствия гарантии отсутствия секретов.',
      ],
    };

    await writeAuditLog({
      userId: req.user!.id,
      role: req.user!.role,
      clinicId,
      organizationId: req.user!.organizationId,
      action: 'BACKUP_CREATED',
      entity: 'clinic',
      entityId: clinicId,
      ip: req.ip || req.socket?.remoteAddress,
      details: {
        recordCounts: Object.fromEntries(
          Object.entries(backup).filter(([key]) => !['metadata', 'exportedAt', 'clinicId', 'clinic', 'warnings'].includes(key))
            .map(([key, value]) => [key, Array.isArray(value) ? value.length : 1]),
        ),
        scope: backup.metadata.scope,
        branchCount: allowedBranchIds?.length ?? null,
        excludedPatientRecords: backup.metadata.excludedPatientRecords,
        excludedRecords: backup.metadata.excludedRecords,
      },
    });

    return res.json({ ok: true, data: backup } satisfies ApiResponse);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Внутренняя ошибка сервера';
    return res.status(500).json({ ok: false, error: message });
  }
});

export { auditRouter };
