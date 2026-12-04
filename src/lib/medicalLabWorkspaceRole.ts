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
