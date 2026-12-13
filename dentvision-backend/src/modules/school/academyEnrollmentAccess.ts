export type AcademyEnrollmentAccessAction = 'suspend' | 'restore';

export interface AcademyEnrollmentAccessSnapshot {
  accessStatus: string;
  accessExpiresAt: Date | null;
}

export type AcademyEnrollmentAccessTransition =
  | { ok: true; accessStatus: 'active' | 'suspended' }
  | { ok: false; statusCode: 400 | 409; code: string; error: string };

/**
 * Applies the academy owner's manual access state transition without touching
 * payment state, paid amount, progress, assessment attempts or certificates.
 */
export function transitionAcademyEnrollmentAccess(
  enrollment: AcademyEnrollmentAccessSnapshot,
  action: AcademyEnrollmentAccessAction,
  now: Date = new Date(),
): AcademyEnrollmentAccessTransition {
  if (enrollment.accessStatus === 'refunded' || enrollment.accessStatus === 'expired') {
    return {
      ok: false,
      statusCode: 409,
      code: 'ACADEMY_ENROLLMENT_ACCESS_FINAL',
      error: 'Для возвращённого или истёкшего доступа нельзя менять статус. Оформите новое зачисление по правилам академии.',
    };
  }

  const expiresAt = enrollment.accessExpiresAt ? new Date(enrollment.accessExpiresAt) : null;
  if (expiresAt && expiresAt.getTime() <= now.getTime()) {
    return {
      ok: false,
      statusCode: 409,
      code: 'ACADEMY_ENROLLMENT_ACCESS_EXPIRED',
      error: 'Срок доступа уже истёк. Восстановление без отдельного продления недоступно.',
    };
  }

  if (action === 'suspend') {
    if (enrollment.accessStatus !== 'active') {
      return {
        ok: false,
        statusCode: 409,
        code: 'ACADEMY_ENROLLMENT_ACCESS_NOT_ACTIVE',
        error: 'Приостановить можно только действующий доступ.',
      };
    }
    return { ok: true, accessStatus: 'suspended' };
  }

  if (action === 'restore') {
    if (enrollment.accessStatus !== 'suspended') {
      return {
        ok: false,
        statusCode: 409,
        code: 'ACADEMY_ENROLLMENT_ACCESS_NOT_SUSPENDED',
        error: 'Восстановить можно только ранее приостановленный доступ.',
      };
    }
    return { ok: true, accessStatus: 'active' };
  }

  return {
    ok: false,
    statusCode: 400,
    code: 'ACADEMY_ENROLLMENT_ACCESS_ACTION_INVALID',
    error: 'Недопустимое действие с доступом к курсу.',
  };
}
