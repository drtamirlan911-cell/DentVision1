import {
  dentalLabInquiryBranchScope,
  isLabCoordinatorRole,
  isLabLogisticsRole,
  isLabManagerRole,
  isLabQualityRole,
  isLabTechnicianRole,
} from './labPlatform.authorization.js';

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
}

/** Financial and external-practice contact details belong to the lab management boundary. */
export function canViewDentalLabDirectOrderCommercials(role: unknown): boolean {
  return isLabManagerRole(role);
}

/** Free-text workflow notes may contain commercial contacts or terms; share them with managers only. */
export function projectDentalLabDirectOrderEventNote(
  note: string | null,
  role: unknown,
  hasEffectiveBillingRead = canViewDentalLabDirectOrderCommercials(role),
): string | null {
  return canViewDentalLabDirectOrderCommercials(role) && hasEffectiveBillingRead ? note : null;
}

export function projectDentalLabDirectOrderCommercialFields(
  order: {
    contactNameSnapshot: string | null;
    contactPhoneSnapshot: string | null;
    contactEmailSnapshot: string | null;
    doctorNameSnapshot: string | null;
    acceptedAmountMinor: bigint;
    quoteNoteSnapshot: string | null;
    paymentStatus: string;
  },
  role: unknown,
  hasEffectiveBillingRead = canViewDentalLabDirectOrderCommercials(role),
) {
  const canViewCommercials = canViewDentalLabDirectOrderCommercials(role);
  const canViewFinancials = canViewCommercials && hasEffectiveBillingRead;
  return {
    contactName: canViewCommercials ? order.contactNameSnapshot : null,
    contactPhone: canViewCommercials ? order.contactPhoneSnapshot : null,
    contactEmail: canViewCommercials ? order.contactEmailSnapshot : null,
    doctorName: canViewCommercials ? order.doctorNameSnapshot : null,
    acceptedAmountMinor: canViewFinancials ? order.acceptedAmountMinor.toString() : null,
    quoteNote: canViewFinancials ? order.quoteNoteSnapshot : null,
    paymentStatus: canViewFinancials ? order.paymentStatus : null,
    canViewCommercials,
    canViewFinancials,
  };
}

export function resolveDentalLabDirectOrderReadScope(input: { role: unknown; labId: string; userId: string; branchIds?: readonly string[] }): Record<string, unknown> | null {
  if (isLabManagerRole(input.role)) {
    const branchScope = dentalLabInquiryBranchScope({ role: input.role, branchIds: input.branchIds || [] });
    return branchScope ? { labId: input.labId, ...branchScope } : null;
  }
  if (isLabQualityRole(input.role)) return { labId: input.labId };
  const branchIds = (input.branchIds || []).filter(Boolean);
  if (isLabCoordinatorRole(input.role) || isLabLogisticsRole(input.role)) {
    return branchIds.length ? { labId: input.labId, branchId: { in: [...branchIds] } } : null;
  }
  if (isLabTechnicianRole(input.role) && input.userId) {
    return { labId: input.labId, assignedTechnicianId: input.userId };
  }
  return null;
}

export function canChangeDentalLabDirectOrderStatus(input: { role: unknown; userId: string; assignedTechnicianId?: string | null; fromStatus: unknown; toStatus: unknown }): boolean {
  if (!isDentalLabDirectOrderTransitionAllowed(input.fromStatus, input.toStatus)) return false;
  if (isLabManagerRole(input.role)) return true;
  if (isLabQualityRole(input.role)) return input.fromStatus === 'qc' && ['ready', 'remake'].includes(String(input.toStatus));
  if (isLabCoordinatorRole(input.role)) {
    return (input.fromStatus === 'accepted' && input.toStatus === 'in_progress')
      || (input.fromStatus === 'delayed' && ['in_progress', 'cancelled'].includes(String(input.toStatus)));
  }
  if (isLabTechnicianRole(input.role)) {
    if (!input.userId || input.assignedTechnicianId !== input.userId) return false;
    return (input.fromStatus === 'accepted' && input.toStatus === 'in_progress')
      || (input.fromStatus === 'in_progress' && ['qc', 'remake', 'delayed'].includes(String(input.toStatus)))
      || (input.fromStatus === 'remake' && input.toStatus === 'in_progress');
  }
  return false;
}

export function allowedDentalLabDirectOrderTransitions(input: { role: unknown; userId: string; assignedTechnicianId?: string | null; fromStatus: DentalLabDirectOrderStatus }): DentalLabDirectOrderStatus[] {
  return transitions[input.fromStatus].filter((toStatus) => canChangeDentalLabDirectOrderStatus({ ...input, toStatus }));
}
