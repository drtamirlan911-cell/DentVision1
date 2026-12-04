export interface AIWorkspacePromptContext {
  scopeType?: string | null;
  roleKey?: string | null;
  isPatient?: boolean;
}

const PROMPTS = {
  clinicDoctor: ['Покажи мои приёмы и задачи на сегодня', 'Найди пациентов, которым нужен контроль после лечения', 'Проверь незавершённые планы лечения', 'Подготовь направления на диагностику по моим пациентам'],
  clinicAssistant: ['Покажи расписание и ближайшие записи', 'Найди пациентов, которых нужно подготовить к приёму', 'Покажи неподтверждённые визиты и напоминания', 'Какие задачи ожидают передачи врачу?'],
  clinicOwner: ['Какие задачи клиники требуют моего внимания?', 'Покажи загрузку врачей и свободные окна', 'Проверь просроченные оплаты и финансовые отклонения', 'Какие филиалы или смены требуют внимания?'],
  clinicFinance: ['Покажи оплаты, ожидающие подтверждения', 'Найди счета и задолженности по срокам', 'Подготовь сверку кассы за сегодня', 'Покажи финансовые операции с расхождениями'],
  diagnosticOwner: ['Что сейчас ожидает действия диагностического центра?', 'Покажи исследования с нарушенным сроком выполнения', 'Проверь загрузку кабинетов и оборудования', 'Сводка оплат, комиссий и выплат центра'],
  diagnosticSpecialist: ['Покажи исследования, назначенные мне', 'Найди исследования, ожидающие заключения', 'Покажи результаты, которые нужно проверить', 'Какие исследования задерживаются по срокам?'],
  diagnosticReception: ['Покажи новые входящие направления', 'Найди записи, которые нужно подтвердить', 'Какие направления ещё не распределены?', 'Покажи пациентов, ожидающих регистрации'],
  diagnosticFinance: ['Покажи оплаты, требующие сверки', 'Какие счета ожидают оплаты?', 'Сводка комиссий и доступных к выплате средств', 'Найди финансовые операции с расхождениями'],
  medicalLabOwner: ['Какие образцы и заказы требуют внимания?', 'Покажи результаты, ожидающие верификации', 'Проверь загрузку лаборатории и просроченные этапы', 'Сводка оплат, комиссий и выплат лаборатории'],
  medicalLabTechnician: ['Покажи образцы, назначенные мне', 'Какие исследования ожидают выполнения?', 'Найди образцы с нарушением срока или маркировки', 'Покажи заказы, которые нужно передать на следующий этап'],
  medicalLabQuality: ['Покажи результаты, ожидающие контроля качества', 'Найди исследования с отклонениями и замечаниями', 'Какие результаты ожидают моей верификации?', 'Покажи повторные исследования и причины возврата'],
  medicalLabFinance: ['Покажи счета и оплаты медицинской лаборатории', 'Какие начисления и комиссии ожидают сверки?', 'Покажи доступные к выплате средства', 'Найди финансовые операции с расхождениями'],
  dentalLabOwner: ['Какие зуботехнические заказы требуют внимания?', 'Покажи работы с приближающимся сроком сдачи', 'Какие кейсы ожидают контроля качества?', 'Сводка начислений, комиссий и выплат лаборатории'],
  dentalLabTechnician: ['Покажи кейсы, назначенные мне в производство', 'Какие этапы изготовления нужно завершить?', 'Найди работы, ожидающие передачи на QC', 'Покажи задержанные кейсы и причины'],
  dentalLabQuality: ['Покажи кейсы, ожидающие контроля качества', 'Найди замечания и повторные изготовления', 'Какие работы требуют решения по QC?', 'Покажи кейсы, готовые к упаковке и отправке'],
  dentalLabFinance: ['Покажи счета и оплаты зуботехнической лаборатории', 'Какие комиссии и начисления ожидают сверки?', 'Покажи средства, доступные к выплате', 'Найди финансовые операции с расхождениями'],
  supplierOwner: ['Покажи новые заказы поставщика', 'Найди товары с низким остатком', 'Какие отправления и возвраты задерживаются?', 'Проверь продажи, комиссии и расчёты с площадкой'],
  supplierStaff: ['Покажи заказы, которые нужно принять или собрать', 'Найди позиции, требующие пополнения склада', 'Покажи отправления, ожидающие подтверждения', 'Какие возвраты требуют моего ответа?'],
  lecturer: ['Покажи мои курсы и ближайшие занятия', 'Какие задания ожидают проверки?', 'Покажи прогресс моих учебных групп', 'Найди студентов, которым нужна обратная связь'],
  academyOwner: ['Покажи ближайшие старты и занятия академии', 'Какие группы и зачисления требуют внимания?', 'Покажи задания, ожидающие проверки преподавателя', 'Сводка оплат, возвратов и выплат преподавателям'],
  employer: ['Покажи новые отклики на мои вакансии', 'Какие собеседования запланированы?', 'Найди кандидатов, ожидающих ответа', 'Какие предложения или этапы найма просрочены?'],
  patient: ['Покажи мои ближайшие записи', 'Объясни мой результат или заключение простыми словами', 'Какие рекомендации врача мне нужно выполнить?', 'Где посмотреть мои обращения и покупки?'],
  student: ['Продолжить обучение с того места, где я остановился', 'Покажи задания и сроки сдачи', 'Какие занятия и события стоят в расписании?', 'Покажи мой прогресс и доступные сертификаты'],
  general: ['Что мне нужно сделать сегодня?', 'Покажи мои задачи и уведомления', 'Найди стоматологический материал для моей задачи', 'Подбери курс для профессионального развития'],
} as const;

function hasRole(role: string, ...tokens: string[]): boolean {
  return tokens.some((token) => role.includes(token));
}

/** Resolve AI starter suggestions exclusively from the active workspace and role. */
export function getAIWorkspacePrompts(context: AIWorkspacePromptContext = {}): string[] {
  const scope = String(context.scopeType || '').trim().toUpperCase();
  const role = String(context.roleKey || '').trim().toLowerCase();

  if (context.isPatient || role === 'patient') return [...PROMPTS.patient];
  if (scope === 'CLINIC') {
    if (hasRole(role, 'cashier', 'finance', 'accountant')) return [...PROMPTS.clinicFinance];
    if (hasRole(role, 'doctor', 'dentist', 'clinician')) return [...PROMPTS.clinicDoctor];
    if (hasRole(role, 'assistant', 'reception', 'nurse')) return [...PROMPTS.clinicAssistant];
    return [...PROMPTS.clinicOwner];
  }
  if (scope === 'DIAGNOSTIC_CENTER') {
    if (hasRole(role, 'finance', 'cashier', 'accountant')) return [...PROMPTS.diagnosticFinance];
    if (hasRole(role, 'reception', 'operator', 'registrar')) return [...PROMPTS.diagnosticReception];
    if (hasRole(role, 'radiolog', 'technician')) return [...PROMPTS.diagnosticSpecialist];
    return [...PROMPTS.diagnosticOwner];
  }
  if (scope === 'LABORATORY' || scope === 'MEDICAL_LAB' || scope === 'MEDICAL_LABORATORY') {
    // The shared LABORATORY scope includes both verticals; use the active role key
    // to distinguish dental production and QC from medical specimen processing.
    if (hasRole(role, 'dental', 'cad', 'ceramist', 'dental_technician', 'qc_specialist')) {
      if (hasRole(role, 'finance', 'cashier', 'accountant')) return [...PROMPTS.dentalLabFinance];
      if (hasRole(role, 'owner', 'admin', 'director', 'manager')) return [...PROMPTS.dentalLabOwner];
      if (hasRole(role, 'quality', 'qc')) return [...PROMPTS.dentalLabQuality];
      return [...PROMPTS.dentalLabTechnician];
    }
    if (hasRole(role, 'finance', 'cashier', 'accountant')) return [...PROMPTS.medicalLabFinance];
    if (hasRole(role, 'quality', 'validator', 'verifier', 'qc')) return [...PROMPTS.medicalLabQuality];
    if (hasRole(role, 'technician', 'lab_tech', 'operator', 'technologist')) return [...PROMPTS.medicalLabTechnician];
    return [...PROMPTS.medicalLabOwner];
  }
  if (scope === 'DENTAL_LAB' || scope === 'DENTAL_LABORATORY') {
    if (hasRole(role, 'finance', 'cashier', 'accountant')) return [...PROMPTS.dentalLabFinance];
    if (hasRole(role, 'quality', 'qc')) return [...PROMPTS.dentalLabQuality];
    if (hasRole(role, 'technician', 'cad', 'ceramist', 'production')) return [...PROMPTS.dentalLabTechnician];
    return [...PROMPTS.dentalLabOwner];
  }
  if (scope === 'SUPPLIER' || scope === 'SUPPLIER_COMPANY') {
    if (hasRole(role, 'owner', 'admin', 'director', 'manager')) return [...PROMPTS.supplierOwner];
    return [...PROMPTS.supplierStaff];
  }
  if (scope === 'LECTURER') return [...PROMPTS.lecturer];
  if (scope === 'ACADEMY') return [...PROMPTS.academyOwner];
  if (scope === 'EMPLOYER') return [...PROMPTS.employer];
  if (scope === 'PARTNER') return [...PROMPTS.supplierStaff];
  if (hasRole(role, 'student', 'learner')) return [...PROMPTS.student];
  return [...PROMPTS.general];
}
