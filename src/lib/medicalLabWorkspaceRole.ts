export type MedicalLabRoleGuideKind = 'finance' | 'reception' | 'validation' | 'interpretation' | 'quality' | 'technician' | 'management' | 'general';

export interface MedicalLabRoleGuide {
  kind: MedicalLabRoleGuideKind;
  role: string;
  heading: string;
  description: string;
  steps: string[];
}

function roleTokens(roleKey?: string | null): string[] {
  return String(roleKey || '')
    .toLowerCase()
    .split(/[\s,]+/)
    .map((value) => value.trim())
    .filter(Boolean);
}

export function isMedicalLabWorkspaceScope(scopeType?: string | null): boolean {
  return ['LABORATORY', 'MEDICAL_LAB', 'MEDICAL_LABORATORY'].includes(
    String(scopeType || '').trim().toUpperCase(),
  );
}

/**
 * React Query cache scope for the authenticated laboratory workspace.
 * User identity is required because one QueryClient may outlive an auth change.
 */
export function buildMedicalLabWorkspaceCacheScope(
  userId: string | null | undefined,
  organizationId: string,
  scopeId: string,
  branchId: string,
  roleScope: string,
): string {
  return JSON.stringify([
    String(userId || ''),
    organizationId,
    scopeId,
    branchId,
    roleScope,
  ]);
}

/**
 * The role guide is a workspace orientation, not an authorization policy.
 * All actions remain gated by server-backed capabilities in the workspace.
 * Management roles must not fall through to the generic "employee" message.
 */
export function resolveMedicalLabRoleGuide(
  roleKey?: string | null,
  canReadFinance = false,
): MedicalLabRoleGuide {
  const roles = roleTokens(roleKey);
  const has = (...values: string[]) => values.some((value) => roles.some((role) =>
    role === value || role.endsWith(`.${value}`) || role.endsWith(`_${value}`),
  ));
  const finance = has('finance', 'accountant');
  const management = has('owner', 'admin', 'manager', 'director');
  const reception = has('reception', 'operator');
  const validator = has('validator');
  const doctor = has('doctor');
  const quality = has('quality');
  const technician = has('technician', 'lab_tech');
  const financeOnly = finance && !management && !reception && !validator && !doctor && !quality && !technician;

  if (financeOnly) {
    return {
      kind: 'finance',
      role: 'Финансовый специалист',
      heading: 'Проверяйте счета и выплаты лаборатории',
      description: 'Работайте с финансовым разделом: проверяйте начисления, доступный баланс и заявки на выплату. Лабораторные операции остаются у профильных сотрудников.',
      steps: ['Откройте финансовый раздел', 'Проверьте счета и доступный баланс', 'Отправьте заявку на выплату и отслеживайте статус'],
    };
  }

  if (reception && !management) {
    return {
      kind: 'reception',
      role: 'Регистратура',
      heading: 'Принимайте направления и регистрируйте биоматериал',
      description: 'Ваш рабочий маршрут начинается с входящих заказов и приёмки. Проверяйте данные направления, маркировку и передачу образца.',
      steps: ['Откройте поток направлений', 'Проверьте заказ и зарегистрируйте образец', 'Передайте материал на следующий этап'],
    };
  }

  if (validator && !management) {
    return {
      kind: 'validation',
      role: 'Валидатор результатов',
      heading: 'Проверяйте результаты перед выпуском',
      description: 'Проверяйте полноту показателей, референсные значения и флаги отклонений. Подтверждайте результат или возвращайте его ответственному сотруднику с замечанием.',
      steps: ['Откройте результаты, ожидающие валидации', 'Сверьте показатели, единицы и референсные диапазоны', 'Подтвердите выпуск или верните результат на исправление'],
    };
  }

  if (doctor && !management) {
    return {
      kind: 'interpretation',
      role: 'Врач лаборатории',
      heading: 'Интерпретируйте результаты исследований',
      description: 'Изучайте показатели вместе с доступным клиническим контекстом. Вносите врачебную интерпретацию и заключение в пределах назначенных полномочий.',
      steps: ['Откройте результаты, назначенные на интерпретацию', 'Оцените показатели и клинический контекст', 'Сохраните интерпретацию и передайте результат на следующий этап'],
    };
  }

  if (quality && !management) {
    return {
      kind: 'quality',
      role: 'Специалист по качеству',
      heading: 'Контролируйте качество лабораторного процесса',
      description: 'Проверяйте выполнение контрольных процедур, полноту записей и отклонения процесса. Фиксируйте замечания и направляйте проблему на корректирующее действие.',
      steps: ['Откройте очередь контроля качества', 'Проверьте контрольные записи и отклонения', 'Зафиксируйте результат проверки и корректирующее действие'],
    };
  }

  if (technician && !management) {
    return {
      kind: 'technician',
      role: 'Лаборант',
      heading: 'Выполняйте исследования и отслеживайте образцы',
      description: 'Ваш основной рабочий участок — текущие заказы и биоматериалы. Обновляйте только свой этап и фиксируйте сканирование при приёмке.',
      steps: ['Откройте поток исследований', 'Проверьте статус и маркировку образца', 'Выполните исследование и сохраните результат'],
    };
  }

  if (management) {
    const managementRole = has('owner') ? 'Владелец'
      : has('director') ? 'Директор'
        : has('admin') ? 'Администратор'
          : 'Управляющий';
    const role = `${managementRole} медицинской лаборатории`;
    return {
      kind: 'management',
      role,
      heading: 'Управляйте работой медицинской лаборатории',
      description: 'Контролируйте входящие заказы, движение биоматериала, загрузку исследований и выпуск результатов. Финансовые действия доступны в пределах выданных прав.',
      steps: [
        'Проверьте входящую очередь и сроки',
        'Отследите образцы, обработку и контроль качества',
        canReadFinance ? 'Сверьте выпуск результатов, счета и выплаты' : 'Проверьте результаты и передачу на верификацию',
      ],
    };
  }

  return {
    kind: 'general',
    role: 'Сотрудник медицинской лаборатории',
    heading: 'Продвигайте заказы по этапам лабораторного процесса',
    description: 'Поток показывает, какие исследования ожидают действия. Откройте заказ, выполните доступный этап и передайте его следующей ответственной роли.',
    steps: ['Проверьте очередь исследований', 'Откройте заказ и выполните свой этап', 'Передайте результат на проверку или выпуск'],
  };
}


export type MedicalLabQueueId = 'all' | 'intake' | 'processing' | 'quality' | 'validation' | 'interpretation';

export interface MedicalLabQueueView {
  id: MedicalLabQueueId;
  label: string;
  statuses: readonly string[] | null;
}

const MEDICAL_LAB_QUEUE_DEFINITIONS: Record<Exclude<MedicalLabQueueId, 'all'>, Omit<MedicalLabQueueView, 'id'>> = {
  intake: { label: 'Приёмка', statuses: ['ordered', 'sample_collected'] },
  processing: { label: 'Исследования и доработка', statuses: ['received', 'processing', 'result_ready'] },
  quality: { label: 'Контроль качества', statuses: ['result_ready'] },
  validation: { label: 'Валидация', statuses: ['result_ready'] },
  interpretation: { label: 'Интерпретация', statuses: ['verified'] },
};

const MEDICAL_LAB_ALL_QUEUE: MedicalLabQueueView = {
  id: 'all',
  label: 'Все направления',
  statuses: null,
};

/**
 * Builds only the task queues supported by the active member's server-issued
 * capabilities. This controls presentation, never grants API access.
 */
export function resolveMedicalLabQueueViews(
  roleKey: string | null | undefined,
  capabilities: readonly string[],
): MedicalLabQueueView[] {
  const available = new Set(capabilities);
  const roles = roleTokens(roleKey);
  const management = roles.some((role) =>
    ['owner', 'admin', 'manager', 'director'].some((value) =>
      role === value || role.endsWith(`.${value}`) || role.endsWith(`_${value}`),
    ),
  );
  const views: MedicalLabQueueView[] = [];

  if (available.has('specimen.collect') || available.has('specimen.receive')) {
    views.push({ id: 'intake', ...MEDICAL_LAB_QUEUE_DEFINITIONS.intake });
  }
  if (available.has('order.process') || available.has('result.write')) {
    views.push({ id: 'processing', ...MEDICAL_LAB_QUEUE_DEFINITIONS.processing });
  }
  if (available.has('quality.perform')) {
    views.push({ id: 'quality', ...MEDICAL_LAB_QUEUE_DEFINITIONS.quality });
  }
  if (available.has('result.verify')) {
    views.push({ id: 'validation', ...MEDICAL_LAB_QUEUE_DEFINITIONS.validation });
  }
  if (available.has('result.interpret')) {
    views.push({ id: 'interpretation', ...MEDICAL_LAB_QUEUE_DEFINITIONS.interpretation });
  }

  if (views.length > 1 && (management || roles.length > 1)) {
    return [MEDICAL_LAB_ALL_QUEUE, ...views];
  }
  return views;
}

export function resolveMedicalLabDefaultQueue(
  roleKey: string | null | undefined,
  views: readonly MedicalLabQueueView[],
): MedicalLabQueueView | null {
  if (views.length === 0) return null;

  const preferredByRole: Partial<Record<MedicalLabRoleGuideKind, MedicalLabQueueId>> = {
    reception: 'intake',
    technician: 'processing',
    quality: 'quality',
    validation: 'validation',
    interpretation: 'interpretation',
    management: 'all',
  };
  const preferred = preferredByRole[resolveMedicalLabRoleGuide(roleKey).kind];
  return views.find((view) => view.id === preferred) || views[0];
}

export function resolveMedicalLabQueueSelection(
  requestedId: string | null | undefined,
  views: readonly MedicalLabQueueView[],
  fallbackId?: MedicalLabQueueId | null,
): MedicalLabQueueView | null {
  const requested = views.find((view) => view.id === requestedId);
  if (requested) return requested;
  return views.find((view) => view.id === fallbackId) || views[0] || null;
}

export function filterMedicalLabOrdersByQueue<T extends { status: string; metadata?: unknown; interpretation?: string | null }>(
  orders: readonly T[],
  queue: MedicalLabQueueView | null | undefined,
  currentUserId?: string | null,
): T[] {
  if (!queue || !queue.statuses) return [...orders];

  const qualityControlOf = (order: T): Record<string, unknown> => {
    const metadata = order.metadata;
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return {};
    const qualityControl = (metadata as Record<string, unknown>).qualityControl;
    return qualityControl && typeof qualityControl === 'object' && !Array.isArray(qualityControl)
      ? qualityControl as Record<string, unknown>
      : {};
  };

  if (queue.id === 'processing') {
    return orders.filter((order) =>
      order.status === 'received'
      || order.status === 'processing'
      || (order.status === 'result_ready' && qualityControlOf(order).decision === 'failed'),
    );
  }
  if (queue.id === 'quality') {
    return orders.filter((order) => {
      if (!queue.statuses?.includes(order.status)) return false;
      const qualityControl = qualityControlOf(order);
      return !qualityControl.decision && !qualityControl.performedByUserId && !qualityControl.performedAt;
    });
  }
  if (queue.id === 'validation') {
    return orders.filter((order) => {
      if (!queue.statuses?.includes(order.status)) return false;
      const qualityControl = qualityControlOf(order);
      return qualityControl.decision === 'passed'
        && Boolean(qualityControl.performedByUserId)
        && (!currentUserId || qualityControl.performedByUserId !== currentUserId);
    });
  }
  if (queue.id === 'interpretation') {
    return orders.filter((order) => queue.statuses?.includes(order.status) && !order.interpretation?.trim());
  }

  const statuses = new Set(queue.statuses);
  return orders.filter((order) => statuses.has(order.status));
}
