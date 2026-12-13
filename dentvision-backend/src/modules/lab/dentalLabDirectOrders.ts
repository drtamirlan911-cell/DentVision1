export type DentalLabDirectOrderStatus = 'accepted' | 'in_progress' | 'qc' | 'ready' | 'remake' | 'delayed' | 'cancelled' | 'completed';

const transitions: Record<DentalLabDirectOrderStatus, DentalLabDirectOrderStatus[]> = {
  accepted: ['in_progress', 'cancelled'],
  in_progress: ['qc', 'remake', 'delayed', 'cancelled'],
  qc: ['ready', 'remake'],
  ready: ['completed'],
  remake: ['in_progress', 'cancelled'],
  delayed: ['in_progress', 'cancelled'],
  cancelled: [],
  completed: [],
};

export function isDentalLabDirectOrderTransitionAllowed(fromStatus: unknown, toStatus: unknown): boolean {
  if (typeof fromStatus !== 'string' || typeof toStatus !== 'string') return false;
  return (transitions[fromStatus as DentalLabDirectOrderStatus] || []).includes(toStatus as DentalLabDirectOrderStatus);
};

export function resolveDentalLabDirectOrderReadScope(input: { role: unknown; labId: string; userId: string; branchIds?: readonly string[] }): Record<string, unknown> | null {
  const role = String(input.role || '').trim().toLowerCase();
  const branchIds = (input.branchIds || []).filter(Boolean);
  const managerRoles = new Set(['owner', 'admin', 'director', 'lab_manager', 'manager']);
  const qualityRoles = new Set(['quality', 'qc', 'qc_specialist', 'lab_quality']);
  const coordinatorRoles = new Set(['branch_manager', 'coordinator', 'lab_coordinator', 'reception']);
  const logisticsRoles = new Set(['logistics', 'courier', 'lab_logistics']);
  const technicianRoles = new Set(['technician', 'lab_technician', 'dental_lab_technician']);
  if (managerRoles.has(role) || qualityRoles.has(role)) return { labId: input.labId };
  if (coordinatorRoles.has(role) || logisticsRoles.has(role)) {
    return branchIds.length ? { labId: input.labId, branchId: { in: [...branchIds] } } : null;
  }
  if (technicianRoles.has(role) && input.userId) return { labId: input.labId, assignedTechnicianId: input.userId };
  return null;
}

export function canChangeDentalLabDirectOrderStatus(input: { role: unknown; userId: string; assignedTechnicianId?: string | null; fromStatus: unknown; toStatus: unknown }): boolean {
  const role = String(input.role || '').trim().toLowerCase();
  const valid = isDentalLabDirectOrderTransitionAllowed(input.fromStatus, input.toStatus);
  if (!valid) return false;
  const managers = new Set(['owner', 'admin', 'director', 'lab_manager', 'manager']);
  const quality = new Set(['quality', 'qc', 'qc_specialist', 'lab_quality']);
  const coordinators = new Set(['branch_manager', 'coordinator', 'lab_coordinator', 'reception']);
  const technicians = new Set(['technician', 'lab_technician', 'dental_lab_technician']);
  if (managers.has(role)) return true;
  if (quality.has(role)) return input.fromStatus === 'qc' && ['ready', 'remake'].includes(String(input.toStatus));
  if (coordinators.has(role)) return ['accepted', 'delayed'].includes(String(input.fromStatus)) && ['in_progress', 'cancelled'].includes(String(input.toStatus));
  if (technicians.has(role)) {
    if (!input.userId || input.assignedTechnicianId !== input.userId) return false;
    return (input.fromStatus === 'accepted' && input.toStatus === 'in_progress')
      || (input.fromStatus === 'in_progress' && ['qc', 'remake', 'delayed'].includes(String(input.toStatus)))
      || (input.fromStatus === 'remake' && input.toStatus === 'in_progress');
  }
  return false;
}
