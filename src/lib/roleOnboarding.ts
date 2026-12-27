import { iamPermissionSatisfies } from "../iam/resolver";
import { canAccessPage, pageIdFromPath } from "./roleAccess";

export interface RoleOnboardingWorkspace {
  id?: string;
  scopeType?: string;
  scopeId?: string;
  organizationId?: string;
  name?: string;
  roleKey?: string;
  roleLabel?: string;
  role?: string;
}

export interface RoleOnboardingContext {
  workspace?: RoleOnboardingWorkspace | null;
  effectiveRole?: string | null;
  role?: string | null;
  roleLabel?: string | null;
  permissions: readonly string[];
  pages?: readonly string[];
}

export interface RoleOnboardingTask {
  id: string;
  title: string;
  description: string;
  href: string;
  actionLabel: string;
  requiredPermissions?: readonly string[];
  requiredPage?: string;
}

export interface RoleOnboardingTourStep {
  target: string;
  title: string;
  description: string;
}

export interface RoleOnboardingScenario {
  key: string;
  roleKey: string;
  roleLabel: string;
  title: string;
  description: string;
  benefits: readonly string[];
  setupIntro: string;
  tasks: readonly RoleOnboardingTask[];
  tour: readonly RoleOnboardingTourStep[];
}

function requiredPageForHref(href: string): string | undefined {
  const path = href.split(/[?#]/, 1)[0];
  if (path === "/employer") return "employer";
  if (path === "/quality") return "quality";
  if (path === "/diagnostics/settlements") return "diagnostics";
  if (path.startsWith("/academy/")) return "school";
  return pageIdFromPath(path) || undefined;
}

const task = (
  id: string,
  title: string,
  description: string,
  href: string,
  requiredPermissions?: readonly string[],
  requiredPage?: string,
): RoleOnboardingTask => ({
  id,
  title,
  description,
  href,
  actionLabel: "Открыть раздел",
  ...(requiredPermissions?.length ? { requiredPermissions } : {}),
  ...(requiredPage || requiredPageForHref(href) ? { requiredPage: requiredPage || requiredPageForHref(href) } : {}),
});

const CLINIC_TASKS: readonly RoleOnboardingTask[] = [
  task("clinic.profile", "Проверьте профиль клиники", "Название, контакты и параметры организации должны соответствовать реальным данным.", "/crm/clinic-settings", ["settings.manage"]),
  task("clinic.team", "Подключите сотрудников", "Пригласите команду и назначьте только необходимые роли и филиалы.", "/crm/staff", ["staff.read"]),
  task("clinic.services", "Проверьте прайс-лист", "Актуальные услуги и цены станут основой записи и расчётов.", "/crm/pricelist", ["billing.read"]),
  task("clinic.schedule", "Настройте расписание", "Проверьте рабочие часы и доступность специалистов.", "/crm/schedule", ["appointments.read", "appointment.read"]),
  task("clinic.patients", "Откройте список пациентов", "Здесь ведётся работа с пациентами в пределах выданного доступа.", "/crm/patients", ["patients.read", "patient.read"]),
  task("clinic.lab", "Откройте лабораторную очередь", "Проверьте доступные заказы и статусы лабораторных работ клиники.", "/crm/lab", ["appointment.read"]),
  task("clinic.partners", "Подключите партнёрские направления", "Настройте взаимодействие с диагностическими центрами и лабораториями.", "/crm/partners", ["diagnostics.read", "lab.read"]),
  task("clinic.finance", "Проверьте финансовый раздел", "Поступления, счета и финансовые сводки доступны только при соответствующих правах.", "/crm/finance", ["billing.read"]),
  task("clinic.first-appointment", "Перейдите к первой записи", "Начните с реальной записи или откройте расписание на текущий день.", "/crm/schedule", ["appointments.write", "appointments.read", "appointment.write", "appointment.read"]),
];

const CLINIC_ROLE_COPY: Record<string, { title: string; description: string; benefits: readonly string[]; setup: string }> = {
  owner: {
    title: "Управляйте клиникой как единым бизнесом",
    description: "Настройте организацию, команду и ключевые процессы. Финансовые и клинические действия появятся только в пределах ваших фактических разрешений.",
    benefits: ["Контроль работы клиники и филиалов", "Команда и доступы в одном контексте", "Показатели и финансы при наличии прав"],
    setup: "Начните с профиля клиники и состава команды, затем проверьте расписание и первый рабочий поток.",
  },
  director: {
    title: "Координируйте работу клиники",
    description: "Вам доступны организационные и операционные процессы в пределах назначенной роли и разрешений.",
    benefits: ["Организация ежедневной работы", "Координация команды и расписания", "Контроль доступных показателей"],
    setup: "Проверьте основные процессы, команду и расписание, которыми вы управляете.",
  },
  admin: {
    title: "Организуйте ежедневную работу клиники",
    description: "Управляйте административными задачами, обращениями и операциями, разрешёнными вашей ролью.",
    benefits: ["Пациенты и записи", "Работа сотрудников", "Административные и финансовые процессы по доступу"],
    setup: "Проверьте очередь задач, расписание, команду и доступные настройки.",
  },
  manager: {
    title: "Держите операционную работу под контролем",
    description: "Работайте с процессами и филиалами, к которым вас подключил владелец организации.",
    benefits: ["Задачи назначенного филиала", "Расписание и команда", "Операционные показатели при наличии прав"],
    setup: "Убедитесь, что выбран нужный филиал, затем проверьте расписание и рабочие очереди.",
  },
  doctor: {
    title: "Начните с медицинской работы",
    description: "Ваш кабинет помогает вести приём, работать с медицинской документацией и взаимодействовать с диагностикой и лабораториями в разрешённых пределах.",
    benefits: ["Расписание и назначенные пациенты", "Медицинские записи и планы лечения", "Направления и результаты исследований"],
    setup: "Проверьте личный профиль, расписание и разделы, необходимые для приёма.",
  },
  assistant: {
    title: "Поддерживайте врача и ход приёма",
    description: "Работайте с назначенными задачами, расписанием и материалами, которые нужны для вашей роли.",
    benefits: ["Подготовка к приёму", "Операционная поддержка врача", "Координация лабораторных задач по доступу"],
    setup: "Ознакомьтесь с расписанием и назначенными задачами. Медицинское подтверждение остаётся за уполномоченным специалистом.",
  },
  receptionist: {
    title: "Организуйте запись и приём пациентов",
    description: "Ваш рабочий поток начинается с расписания, регистрации и коммуникации с пациентами.",
    benefits: ["Записи и изменения расписания", "Регистрация и обращения", "Организационные статусы"],
    setup: "Проверьте расписание и прайс-лист. Медицинские и финансовые операции вне вашей роли не отображаются.",
  },
  reception: {
    title: "Организуйте запись и приём пациентов",
    description: "Работайте с регистрацией, расписанием и организационными статусами в рамках назначенного филиала.",
    benefits: ["Записи и изменения расписания", "Регистрация обращений", "Организационные статусы"],
    setup: "Проверьте расписание и доступные формы регистрации.",
  },
  cashier: {
    title: "Работайте с оплатами и кассовыми операциями",
    description: "Ваш кабинет сосредоточен на платежах и счетах. Медицинские функции не входят в кассовую роль.",
    benefits: ["Приём и проверка оплат", "Счета и задолженности", "Операции в рамках выданных прав"],
    setup: "Откройте кассу и изучите доступные операции, прежде чем проводить первую оплату.",
  },
  accountant: {
    title: "Контролируйте финансовую картину",
    description: "Работайте с финансовыми данными и отчётностью без автоматического доступа к медицинской информации.",
    benefits: ["Финансовые отчёты", "Сверка и контроль операций", "Аудит доступных финансовых действий"],
    setup: "Проверьте финансовые разделы и отчёты, которые доступны вашей роли.",
  },
  intern: {
    title: "Освойте свой рабочий маршрут",
    description: "Начните с доступных расписания и учебных материалов. Действия с медицинскими данными ограничены назначенной ролью.",
    benefits: ["Личный профиль", "Расписание и назначенные задачи", "Обучающие материалы"],
    setup: "Ознакомьтесь с профилем, расписанием и правилами доступа.",
  },
  lab: {
    title: "Координируйте лабораторные задачи клиники",
    description: "Работайте с лабораторными заказами и передачей результатов в рамках своего доступа.",
    benefits: ["Рабочая очередь лаборатории", "Статусы и результаты", "Взаимодействие с клинической командой"],
    setup: "Откройте лабораторный раздел и проверьте доступные вам очереди.",
  },
};

const DIAGNOSTIC_ROLE_COPY: Record<string, { title: string; description: string; benefits: readonly string[]; setup: string }> = {
  diagnostic_owner: {
    title: "Развивайте диагностический центр как самостоятельный бизнес",
    description: "Настройте центр, филиалы, услуги и публичную представленность. DentVision помогает получать обращения не только по направлениям клиник, но и от самостоятельных клиентов.",
    benefits: ["Собственные услуги и точки оказания услуг", "Заказы от клиник и самостоятельные обращения", "Операции, команда и расчёты в пределах прав"],
    setup: "Сначала проверьте карточку центра и услуги, затем откройте входящие заказы и канал самостоятельного поиска.",
  },
  diagnostic_admin: {
    title: "Организуйте работу диагностического центра",
    description: "Ведите настройки и ежедневные процессы центра в пределах разрешений администратора.",
    benefits: ["Услуги и рабочие процессы", "Сотрудники и очереди", "Обработка заказов и передача результатов"],
    setup: "Проверьте настройки центра, доступные разделы команды и рабочую очередь.",
  },
  diagnostic_manager: {
    title: "Управляйте работой филиала диагностики",
    description: "Координируйте операции назначенного филиала, персонал и ход исследований.",
    benefits: ["Очереди филиала", "Назначение и контроль операций", "Сроки и статусы исследований"],
    setup: "Проверьте выбранный филиал, календарь и очередь исследований.",
  },
  diagnostic_operator: {
    title: "Обрабатывайте диагностические заказы",
    description: "Ваш рабочий процесс — принять заказ, проверить данные и передать его на выполнение.",
    benefits: ["Входящие заказы", "Рабочие статусы", "Файлы и передача результата в рамках доступа"],
    setup: "Откройте рабочую очередь и изучите статусы заказа.",
  },
  radiologist: {
    title: "Работайте с диагностическими исследованиями",
    description: "Переходите к назначенным исследованиям, интерпретации и валидации результатов в рамках клинических полномочий.",
    benefits: ["Назначенные исследования", "Работа с результатами", "Клиническая валидация при наличии прав"],
    setup: "Откройте очередь назначенных исследований и проверьте процесс оформления результата.",
  },
  diagnostic_radiologist: {
    title: "Работайте с диагностическими исследованиями",
    description: "Переходите к назначенным исследованиям, интерпретации и валидации результатов в рамках клинических полномочий.",
    benefits: ["Назначенные исследования", "Работа с результатами", "Клиническая валидация при наличии прав"],
    setup: "Откройте очередь назначенных исследований и проверьте процесс оформления результата.",
  },
  radiology_technician: {
    title: "Выполняйте технические этапы исследований",
    description: "Ведите назначенные технические операции, подготовку и передачу файлов исследования.",
    benefits: ["Техническая рабочая очередь", "Файлы исследования", "Передача результата на клиническую проверку"],
    setup: "Проверьте календарь и назначенные исследования. Финальную клиническую валидацию выполняет уполномоченный специалист.",
  },
  diagnostic_reception: {
    title: "Принимайте обращения и регистрируйте заказы",
    description: "Сосредоточьтесь на регистрации клиентов, заказов и организационных статусах.",
    benefits: ["Приём обращений", "Регистрация заказов", "Организационные статусы и расчёты по доступу"],
    setup: "Ознакомьтесь с входящей очередью и формой регистрации.",
  },
  diagnostic_finance: {
    title: "Контролируйте расчёты диагностического центра",
    description: "Работайте с доступными финансовыми операциями и аналитикой без лишнего доступа к клиническим данным.",
    benefits: ["Расчёты и выплаты", "Финансовая аналитика", "Сверка операций"],
    setup: "Откройте финансовый раздел и проверьте доступные отчёты.",
  },
  diagnostic_quality: {
    title: "Следите за качеством диагностических процессов",
    description: "Контролируйте качество результатов и аудит рабочих процессов в пределах своей роли.",
    benefits: ["Контроль качества", "Проверка статусов и результатов", "Аудит процессов"],
    setup: "Откройте раздел результатов и доступные показатели качества.",
  },
};

const MEDICAL_LAB_ROLE_COPY: Record<string, { title: string; description: string; benefits: readonly string[]; setup: string }> = {
  medical_lab_owner: {
    title: "Развивайте медицинскую лабораторию как самостоятельный бизнес",
    description: "Настройте услуги, производственные площадки и каналы получения заказов. Лаборатория может работать с клиниками и самостоятельными клиентами в пределах поддерживаемых процессов.",
    benefits: ["Собственные услуги и производственные точки", "Заказы и обращения из разных каналов", "Команда, сроки и финансы по правам"],
    setup: "Проверьте профиль лаборатории, услуги и рабочую очередь, затем настройте первый производственный поток.",
  },
  medical_lab_admin: {
    title: "Организуйте процессы медицинской лаборатории",
    description: "Настраивайте административные процессы, команду и работу с заказами в пределах разрешений.",
    benefits: ["Заказы и образцы", "Команда и филиалы", "Статусы и результаты исследований"],
    setup: "Откройте лабораторную очередь и проверьте настройки, доступные вашей роли.",
  },
  medical_lab_manager: {
    title: "Управляйте лабораторной сменой",
    description: "Координируйте приём и выполнение заказов в разрешённых филиалах.",
    benefits: ["Очередь лаборатории", "Назначение операций", "Контроль сроков и статусов"],
    setup: "Проверьте филиал, список заказов и доступные статусы.",
  },
  medical_lab_reception: {
    title: "Принимайте заказы лаборатории",
    description: "Регистрируйте обращения и отслеживайте организационные статусы заказов.",
    benefits: ["Регистрация заказов", "Приём образцов по процессу", "Коммуникация и статусы"],
    setup: "Начните с регистрационной очереди и проверьте доступные формы приёма.",
  },
  medical_lab_technician: {
    title: "Выполняйте лабораторные исследования",
    description: "Работайте с назначенными анализами и загружайте результаты. Финальную валидацию выполняет уполномоченный специалист.",
    benefits: ["Назначенные исследования", "Статусы выполнения", "Передача результатов на валидацию"],
    setup: "Откройте очередь назначенных исследований и проверьте этап передачи результата.",
  },
  medical_lab_validator: {
    title: "Проверяйте и валидируйте результаты",
    description: "Работайте с назначенными результатами и проводите валидацию только при наличии соответствующих полномочий.",
    benefits: ["Назначенные результаты", "Контроль качества данных", "Финальная проверка по разрешениям"],
    setup: "Ознакомьтесь с очередью на валидацию и правилами подтверждения.",
  },
  medical_lab_doctor: {
    title: "Интерпретируйте результаты лаборатории",
    description: "Используйте назначенные результаты для профессиональной интерпретации и подтверждения в пределах вашей роли.",
    benefits: ["Назначенные результаты", "Медицинская интерпретация", "Передача подтверждённого результата"],
    setup: "Откройте назначенные результаты и изучите существующий процесс подтверждения.",
  },
  medical_lab_finance: {
    title: "Контролируйте финансы медицинской лаборатории",
    description: "Ваш кабинет сосредоточен на расчётах, выплатах и финансовых показателях.",
    benefits: ["Сверка расчётов", "Финансовые отчёты", "Аналитика в пределах прав"],
    setup: "Проверьте финансовый раздел и доступные отчёты.",
  },
  medical_lab_quality: {
    title: "Контролируйте качество лабораторных процессов",
    description: "Отслеживайте качество выполнения, статусы и аудируемые процессы без подмены клинической валидации.",
    benefits: ["Контроль качества", "Аудит процессов", "Показатели работы"],
    setup: "Изучите раздел результатов и доступные показатели качества.",
  },
};

const DENTAL_LAB_ROLE_COPY: Record<string, { title: string; description: string; benefits: readonly string[]; setup: string }> = {
  dental_lab_owner: {
    title: "Развивайте зуботехническую лабораторию независимо",
    description: "Покажите клиникам и самостоятельным заказчикам реальные направления производства, условия и точки работы. Принимайте и ведите заказы в одном кабинете.",
    benefits: ["Собственные услуги и производственные площадки", "Заказы от клиник и самостоятельные обращения", "Производство, сроки, качество и финансы по правам"],
    setup: "Проверьте профиль и услуги лаборатории, затем изучите прямые обращения и производственную очередь.",
  },
  dental_lab_admin: {
    title: "Организуйте заказы и производство лаборатории",
    description: "Ведите административные задачи, команду и заказы в рамках своей роли.",
    benefits: ["Приём и координация заказов", "Команда и этапы производства", "Статусы и передача готовой работы"],
    setup: "Проверьте очередь заказов, настройки организации и доступные инструменты команды.",
  },
  dental_lab_manager: {
    title: "Управляйте производственным процессом",
    description: "Координируйте назначенные этапы, исполнителей и сроки в доступных филиалах.",
    benefits: ["Производственная очередь", "Назначение исполнителей", "Контроль сроков и качества"],
    setup: "Откройте производственную очередь и проверьте этапы выполнения заказов.",
  },
  lab_coordinator: {
    title: "Координируйте заказы с клиниками",
    description: "Сопровождайте заказы, согласования и коммуникацию с заказчиками.",
    benefits: ["Заказы и комментарии", "Согласование деталей", "Контроль сроков и статусов"],
    setup: "Начните с входящих заказов и проверьте, как фиксируются изменения и комментарии.",
  },
  dental_technician: {
    title: "Выполняйте назначенные зуботехнические работы",
    description: "Переходите к назначенным заказам и фиксируйте реальные этапы выполнения.",
    benefits: ["Назначенные заказы", "Этапы изготовления", "Передача на контроль качества"],
    setup: "Откройте назначенные заказы и проверьте этапы, доступные вашей роли.",
  },
  cad_designer: {
    title: "Ведите цифровое проектирование",
    description: "Работайте с назначенными цифровыми кейсами и передавайте результат на следующий этап.",
    benefits: ["Назначенные цифровые кейсы", "Материалы и файлы заказа", "Передача проекта в производство"],
    setup: "Проверьте назначенные кейсы и требования к передаче цифрового результата.",
  },
  ceramist: {
    title: "Выполняйте керамические этапы",
    description: "Работайте с назначенными заказами и фиксируйте готовность этапов.",
    benefits: ["Назначенные работы", "Этапы керамического производства", "Передача на проверку"],
    setup: "Откройте очередь своих работ и проверьте доступные статусы.",
  },
  orthodontic_technician: {
    title: "Ведите ортодонтическое производство",
    description: "Работайте с назначенными ортодонтическими заказами и статусами изготовления.",
    benefits: ["Назначенные ортодонтические работы", "Статусы производства", "Передача на контроль качества"],
    setup: "Откройте назначенные работы и изучите рабочий маршрут.",
  },
  qc_specialist: {
    title: "Проверяйте качество готовых работ",
    description: "Проводите контроль качества по назначенным правилам и фиксируйте проверяемые статусы.",
    benefits: ["Очередь контроля качества", "Проверка готовности", "Аудируемые статусы"],
    setup: "Откройте очередь контроля качества и проверьте доступные действия.",
  },
  lab_finance: {
    title: "Контролируйте финансы лаборатории",
    description: "Работайте с финансовыми операциями, счетами и аналитикой в пределах разрешений.",
    benefits: ["Счета и расчёты", "Сверка операций", "Финансовая аналитика"],
    setup: "Ознакомьтесь с финансовыми разделами и отчётами.",
  },
};

const SUPPLIER_ROLE_COPY: Record<string, { title: string; description: string; benefits: readonly string[]; setup: string }> = {
  seller: {
    title: "Развивайте собственный канал продаж",
    description: "Покажите каталог и условия работы, обрабатывайте заказы и используйте DentVision Marketplace как дополнительный канал коммерции, а не только как сервис клинических закупок.",
    benefits: ["Каталог и карточки товаров", "Заказы и исполнение", "Выплаты и аналитика при наличии прав"],
    setup: "Проверьте профиль продавца и каталог, затем откройте список заказов.",
  },
  supplier_owner: {
    title: "Управляйте компанией-поставщиком",
    description: "Настройте компанию, каталог, условия и каналы продаж. Управляйте заказами и командой в рамках разрешений.",
    benefits: ["Самостоятельное привлечение покупателей", "Каталог и управление заказами", "Команда и расчёты по доступу"],
    setup: "Проверьте профиль компании, каталог и рабочий процесс исполнения заказов.",
  },
  supplier_manager: {
    title: "Координируйте работу поставщика",
    description: "Управляйте доступными процессами каталога, заказов и исполнения.",
    benefits: ["Работа с заказами", "Контроль наличия и исполнения", "Аналитика в пределах прав"],
    setup: "Откройте заказы и каталог, чтобы проверить ежедневный рабочий поток.",
  },
  supplier_seller: {
    title: "Работайте с каталогом и заказами",
    description: "Ведите продажи и обработку заказов в рамках выданных разрешений.",
    benefits: ["Карточки товаров", "Поступающие заказы", "Статусы исполнения"],
    setup: "Проверьте каталог и откройте список заказов.",
  },
};

const EMPLOYER_ROLE_COPY: Record<string, { title: string; description: string; benefits: readonly string[]; setup: string }> = {
  employer_owner: {
    title: "Создавайте команду и нанимайте специалистов",
    description: "Настройте профиль работодателя, публикуйте вакансии и ведите процесс подбора в одном рабочем пространстве.",
    benefits: ["Профиль компании", "Вакансии и кандидаты", "Команда рекрутинга по правам"],
    setup: "Проверьте профиль работодателя и откройте рабочее пространство вакансий.",
  },
  employer_recruiter: {
    title: "Ведите подбор специалистов",
    description: "Работайте с вакансиями, кандидатами и этапами подбора в пределах назначенных полномочий.",
    benefits: ["Вакансии и отклики", "Коммуникация с кандидатами", "Этапы найма"],
    setup: "Откройте вакансии и проверьте список текущих откликов.",
  },
  employer_viewer: {
    title: "Следите за ходом подбора",
    description: "Просматривайте доступную информацию о вакансиях и подборе без административных изменений.",
    benefits: ["Доступные вакансии", "Статусы кандидатов по правам", "Обзор процесса подбора"],
    setup: "Откройте рабочее пространство работодателя и изучите доступные сводки.",
  },
};

const CLINIC_ROLE_TASKS: Record<string, readonly string[]> = {
  owner: ["clinic.profile", "clinic.team", "clinic.services", "clinic.schedule", "clinic.patients", "clinic.partners", "clinic.finance", "clinic.first-appointment"],
  director: ["clinic.profile", "clinic.team", "clinic.schedule", "clinic.patients", "clinic.partners", "clinic.finance"],
  admin: ["clinic.team", "clinic.services", "clinic.schedule", "clinic.patients", "clinic.partners"],
  manager: ["clinic.schedule", "clinic.team", "clinic.patients", "clinic.services"],
  doctor: ["clinic.schedule", "clinic.patients", "clinic.partners", "clinic.first-appointment"],
  assistant: ["clinic.schedule", "clinic.patients", "clinic.partners"],
  receptionist: ["clinic.schedule", "clinic.patients", "clinic.services"],
  reception: ["clinic.schedule", "clinic.patients", "clinic.services"],
  cashier: ["clinic.finance"],
  accountant: ["clinic.finance"],
  intern: ["clinic.schedule", "clinic.patients"],
  lab: ["clinic.lab"],
};

const CLINIC_TASK_BY_ID = Object.fromEntries(CLINIC_TASKS.map((item) => [item.id, item])) as Record<string, RoleOnboardingTask>;

const DIAGNOSTIC_TASKS: readonly RoleOnboardingTask[] = [
  task("diagnostic.profile", "Проверьте профиль центра", "Контакты и описание должны соответствовать действующей организации.", "/diagnostics/settings", ["diagnostics.manage"]),
  task("diagnostic.services", "Проверьте услуги и оборудование", "Укажите только реально доступные направления и ресурсы.", "/diagnostics/settings", ["diagnostics.manage"]),
  task("diagnostic.branches", "Проверьте филиалы и места работы", "Рабочая область должна соответствовать фактическим точкам оказания услуг.", "/settings", ["staff.manage"]),
  task("diagnostic.team", "Проверьте команду и роли", "Сотрудники получают только разрешённый им объём клинической и операционной информации.", "/diagnostics/settings", ["staff.read"]),
  task("diagnostic.inbox", "Откройте очередь исследований", "Здесь обрабатываются доступные центру заказы и статусы.", "/diagnostics/referrals", ["diagnostics.read"]),
  task("diagnostic.calendar", "Проверьте календарь исследований", "Используйте календарь для планирования доступных операций.", "/diagnostics/calendar", ["diagnostics.read"]),
  task("diagnostic.results", "Ознакомьтесь с передачей результатов", "Результаты передаются по действующему рабочему процессу.", "/diagnostics/results", ["diagnostics.read"]),
  task("diagnostic.public-channel", "Проверьте канал самостоятельных обращений", "Откройте публичный каталог, чтобы понимать, как клиент может найти центр без направления клиники.", "/diagnostics/discover"),
  task("diagnostic.finance", "Проверьте расчёты", "Финансовые операции доступны только при наличии разрешений.", "/diagnostics/settlements", ["billing.read"]),
];

const LAB_TASKS: readonly RoleOnboardingTask[] = [
  task("lab.profile", "Проверьте профиль лаборатории", "Актуальные контакты и направления помогают корректно принимать заказы.", "/diagnostics/settings", ["lab.manage"]),
  task("lab.services", "Проверьте услуги и условия выполнения", "Укажите реальные услуги, сроки и условия, которые поддерживает рабочий процесс.", "/diagnostics/settings", ["lab.manage"]),
  task("lab.branches", "Проверьте производственные площадки", "Сверьте филиалы и фактические места выполнения заказов.", "/settings", ["staff.manage"]),
  task("lab.team", "Проверьте команду и исполнителей", "Доступ сотрудников должен соответствовать их производственным и клиническим обязанностям.", "/diagnostics/settings", ["staff.read"]),
  task("lab.orders", "Откройте очередь заказов", "Здесь начинается обработка поступившей работы.", "/diagnostics/lab", ["lab.read"]),
  task("lab.production", "Проверьте этапы и сроки", "Используйте существующие статусы заказа и назначение исполнителей.", "/diagnostics/lab", ["lab.write"]),
  task("lab.results", "Ознакомьтесь с передачей готового результата", "Проверьте фактический способ завершения заказа и передачи результата.", "/diagnostics/lab", ["lab.read"]),
  task("lab.direct-channel", "Проверьте самостоятельный канал обращений", "Ознакомьтесь с публичным каталогом лабораторий и карточкой своего направления.", "/dental-labs/discover"),
  task("lab.finance", "Проверьте расчёты лаборатории", "Финансовые инструменты появляются только при наличии разрешений.", "/diagnostics/settlements", ["billing.read"]),
];

const SUPPLIER_TASKS: readonly RoleOnboardingTask[] = [
  task("supplier.profile", "Проверьте профиль компании", "Уточните контакты и информацию, которую видят покупатели.", "/supplier", ["supplier.manage"]),
  task("supplier.catalog", "Проверьте каталог товаров", "Публикуйте только актуальные товары и реальные условия поставки.", "/shop", ["shop.manage"]),
  task("supplier.orders", "Откройте заказы", "Проверьте путь от поступления заказа до исполнения.", "/supplier", ["orders.read"]),
  task("supplier.team", "Проверьте доступы сотрудников", "Управление командой доступно только владельцу или уполномоченному менеджеру.", "/settings", ["staff.read"]),
  task("supplier.finance", "Проверьте выплаты и аналитику", "Финансовые разделы доступны только при соответствующих правах.", "/supplier", ["billing.read"]),
];

const EMPLOYER_TASKS: readonly RoleOnboardingTask[] = [
  task("employer.profile", "Проверьте профиль работодателя", "Данные компании помогают кандидатам оценить предложение.", "/employer", ["jobs.read"]),
  task("employer.vacancy", "Откройте вакансии", "Проверьте опубликованные и черновые вакансии.", "/employer", ["jobs.read"]),
  task("employer.candidates", "Откройте список кандидатов", "Здесь ведётся подбор и работа с откликами.", "/employer", ["jobs.read"]),
];

const ACADEMY_TASKS: readonly RoleOnboardingTask[] = [
  task("academy.profile", "Проверьте профиль академии", "Уточните информацию об образовательной организации.", "/academy/workspace", ["academy.manage"]),
  task("academy.courses", "Откройте учебные программы", "Проверьте опубликованные курсы и содержание.", "/school", ["academy.read"]),
  task("academy.team", "Проверьте преподавателей и команду", "Управление участниками доступно по роли и разрешениям.", "/academy/workspace?section=team", ["academy.manage"]),
  task("academy.students", "Ознакомьтесь со слушателями", "Переходите к доступным учебным группам и записям.", "/academy/workspace?tab=students", ["academy.read"]),
];

const DEVELOPER_TASKS: readonly RoleOnboardingTask[] = [
  task("developer.console", "Откройте доступные инструменты платформы", "Используйте только те инструменты сопровождения, которые разрешены вашей учётной записи.", "/admin", ["admin.read"]),
  task("developer.quality", "Ознакомьтесь с контролем качества", "Проверяйте сигналы качества и результаты контроля в разрешённом объёме.", "/quality"),
  task("developer.audit", "Проверьте журнал системных событий", "Системные изменения должны оставаться проверяемыми.", "/audit", ["audit.read"]),
  task("developer.security", "Ознакомьтесь с безопасностью", "Работайте с доступными инструментами безопасности без изменения чужих полномочий.", "/security", ["security.read"]),
];

const CONSUMER_TASKS: Record<string, readonly RoleOnboardingTask[]> = {
  user: [
    task("personal.user.profile", "Проверьте личный профиль", "Добавьте актуальные контактные данные.", "/profile"),
    task("personal.user.market", "Откройте каталог", "Изучите предложения поставщиков стоматологической экосистемы.", "/shop"),
    task("personal.user.learning", "Посмотрите учебные материалы", "Откройте доступные курсы и материалы.", "/school"),
    task("personal.user.diagnostics", "Найдите диагностический центр", "Посмотрите доступные центры и варианты самостоятельного обращения.", "/diagnostics/discover"),
  ],
  verified: [
    task("personal.verified.profile", "Проверьте профессиональный профиль", "Поддерживайте актуальные данные своего профиля.", "/profile"),
    task("personal.verified.market", "Изучите предложения рынка", "Просматривайте доступные предложения и каталог.", "/shop"),
    task("personal.verified.learning", "Продолжайте обучение", "Откройте курсы и профессиональные материалы.", "/school"),
    task("personal.verified.diagnostics", "Найдите диагностический центр", "Изучите доступные центры и условия обращения.", "/diagnostics/discover"),
  ],
};

const PERSONAL_TASKS: Record<string, readonly RoleOnboardingTask[]> = {
  patient: [
    task("personal.patient.profile", "Проверьте личный профиль", "Актуальные контактные данные помогают получать уведомления.", "/profile"),
    task("personal.patient.portal", "Откройте личный кабинет", "Здесь отображаются доступные вам записи и документы.", "/patient-portal"),
    task("personal.patient.booking", "Посмотрите доступные варианты записи", "Выберите клинику и время самостоятельно.", "/book/discover"),
  ],
  student: [
    task("personal.student.profile", "Проверьте профиль", "Используйте актуальные данные для учебного профиля.", "/profile"),
    task("personal.student.learning", "Откройте обучение", "Продолжайте доступные курсы и отслеживайте прогресс.", "/school/my-learning"),
  ],
  buyer: [
    task("personal.buyer.profile", "Проверьте профиль покупателя", "Контакты и данные доставки должны быть актуальными.", "/profile"),
    task("personal.buyer.catalog", "Откройте каталог", "Сравните доступные предложения и условия поставщиков.", "/shop"),
    task("personal.buyer.orders", "Проверьте свои заказы", "Статусы доступных покупок находятся в одном разделе.", "/shop/orders"),
  ],
  job_seeker: [
    task("personal.career.profile", "Проверьте профессиональный профиль", "Актуальный профиль помогает работодателям оценить опыт.", "/profile"),
    task("personal.career.jobs", "Откройте вакансии", "Изучите доступные предложения и сохраните подходящие.", "/jobs"),
    task("personal.career.applications", "Проверьте отклики", "Отслеживайте этапы отправленных заявок.", "/career/applications"),
  ],
};

const PATIENT_TOUR: readonly RoleOnboardingTourStep[] = [
  { target: "[data-onboarding='patient-overview']", title: "Ваш личный кабинет", description: "Здесь собраны основные сведения и быстрый переход к доступным действиям пациента." },
  { target: "[data-onboarding='patient-navigation']", title: "Разделы пациента", description: "Переключайтесь между записями, документами, результатами и настройками доступа. Состав разделов зависит от доступных вам данных." },
  { target: "[data-onboarding='patient-content']", title: "Содержимое выбранного раздела", description: "Здесь отображаются только данные, доступные вашему аккаунту. Если клиника ещё не передала информацию, раздел покажет, что делать дальше." },
];

const GLOBAL_TOUR: readonly RoleOnboardingTourStep[] = [
  { target: "[data-onboarding='workspace-switcher']", title: "Ваш рабочий контекст", description: "Здесь видно активную организацию, роль и выбранный рабочий контекст. При наличии нескольких пространств переключайтесь только на нужное." },
  { target: "[data-onboarding='workspace-navigation']", title: "Навигация по доступным разделам", description: "Список разделов зависит от активного контекста и выданных разрешений. Отсутствие пункта означает, что он не входит в текущий доступ." },
  { target: "[data-onboarding='workspace-main']", title: "Рабочая область", description: "Основные задачи выполняются здесь. Начните с следующего пункта персонального чек-листа." },
  { target: "[data-onboarding='workspace-context']", title: "Контекст и помощь AI", description: "Откройте контекстную панель для дополнительных сведений и доступных инструментов." },
];

function normalizeRole(value: unknown): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^clinic\./, "")
    .replace(/[.-]/g, "_");
}

function pickScopedRole(rawRole: string, scopeType: string): string {
  const candidates = rawRole.split(",").map(normalizeRole).filter(Boolean);
  if (scopeType === "LABORATORY") {
    // A legacy multi-role alias does not disclose whether the organization is
    // a medical or dental lab. Keep that identity neutral rather than guessing.
    if (candidates.length > 1 && candidates[0] === "laboratory_technician") return "laboratory_technician";
    const preferredPrefix = candidates.find((role) =>
      role.startsWith("medical_lab_") || role.startsWith("dental_lab_") || role.startsWith("laboratory_"),
    );
    if (preferredPrefix) return preferredPrefix;
  }
  if (scopeType === "DIAGNOSTIC_CENTER") {
    const preferred = candidates.find((role) => role.startsWith("diagnostic_") || role === "radiologist" || role === "radiology_technician");
    if (preferred) return preferred;
  }
  return candidates[0] || "member";
}

function visibleTasks(tasks: readonly RoleOnboardingTask[], permissions: readonly string[], pages?: readonly string[]): RoleOnboardingTask[] {
  return tasks.filter((item) => {
    const permissionAllowed = !item.requiredPermissions?.length || item.requiredPermissions.some((permission) => iamPermissionSatisfies(permissions, permission));
    const pageAllowed = !item.requiredPage || !pages || canAccessPage([...pages], item.requiredPage);
    return permissionAllowed && pageAllowed;
  });
}

function withRoleCopy(
  key: string,
  roleKey: string,
  roleLabel: string,
  copy: { title: string; description: string; benefits: readonly string[]; setup: string },
  tasks: readonly RoleOnboardingTask[],
  permissions: readonly string[],
  pages?: readonly string[],
  tour: readonly RoleOnboardingTourStep[] = GLOBAL_TOUR,
): RoleOnboardingScenario {
  return {
    key,
    roleKey,
    roleLabel,
    title: copy.title,
    description: copy.description,
    benefits: copy.benefits,
    setupIntro: copy.setup,
    tasks: visibleTasks(tasks, permissions, pages),
    tour,
  };
}

export function resolveRoleOnboardingScenario(context: RoleOnboardingContext): RoleOnboardingScenario {
  const workspace = context.workspace || null;
  const scopeType = String(workspace?.scopeType || "PERSONAL").toUpperCase();
  const rawRole = workspace?.roleKey || workspace?.role || context.effectiveRole || context.role || "member";
  const roleKey = pickScopedRole(String(rawRole), scopeType);
  const roleLabel = workspace?.roleLabel || context.roleLabel || roleKey.replace(/_/g, " ");
  const permissions = context.permissions || [];
  const pages = context.pages;

  if (roleKey === "platform_owner") {
    return withRoleCopy("platform_owner", roleKey, "Владелец платформы", {
      title: "Управляйте развитием платформы",
      description: "Владелец платформы работает с коммерческим развитием и агрегированным состоянием продукта. Это отдельный контур, не заменяющий роль суперадминистратора.",
      benefits: ["Агрегированные показатели платформы", "Контроль бизнес-результатов", "Отдельный доступ без смешения с операционным Super Admin"],
      setup: "Начните с доступных показателей платформы, затем проверьте безопасность и аудируемые события.",
    }, [
      task("platform.owner.bi", "Откройте показатели платформы", "Используйте агрегированную аналитику платформы, не переходя в данные отдельных клиник.", "/bi", ["bi.platform"]),
      task("platform.owner.security", "Проверьте настройки безопасности", "Ознакомьтесь с доступными владельцу платформы сведениями о безопасности.", "/security", ["security.read"]),
      task("platform.owner.audit", "Ознакомьтесь с аудитом", "Проверяйте системные события в пределах своего доступа.", "/audit", ["audit.read"]),
    ], permissions, pages);
  }

  if (roleKey === "superadmin") {
    return withRoleCopy("superadmin", roleKey, "Суперадминистратор", {
      title: "Освойте контур системного управления",
      description: "Суперадминистратор отвечает за системное администрирование, контроль доступа и сопровождение организаций. Этот контур не объединяется с владельцем платформы.",
      benefits: ["Управление системными настройками и ролями", "Работа с организациями и обращениями", "Аудит и контроль безопасных действий"],
      setup: "Ознакомьтесь с административной панелью, журналом аудита и разделом поддержки. Перед изменением доступа проверяйте контекст и последствия.",
    }, [
      task("platform.admin.console", "Откройте панель суперадминистратора", "Проверьте доступные системные разделы и организационные инструменты.", "/admin", ["admin.read"]),
      task("platform.admin.security", "Ознакомьтесь с безопасностью", "Проверьте доступные системные настройки и сигналы.", "/security", ["security.read"]),
      task("platform.admin.audit", "Откройте журнал аудита", "Чувствительные административные действия должны оставаться прослеживаемыми.", "/audit", ["audit.read"]),
      task("platform.admin.support", "Откройте обращения клиентов", "Проверьте доступный процесс обработки обращений.", "/help", ["admin.read"]),
    ], permissions, pages);
  }

  if (roleKey === "support") {
    return withRoleCopy("support", roleKey, "Сотрудник поддержки", {
      title: "Помогайте клиентам безопасно и последовательно",
      description: "Рабочее пространство поддержки предназначено для обращений и помощи пользователям. Оно не предоставляет административные полномочия суперадминистратора.",
      benefits: ["Очередь клиентских обращений", "Коммуникация и статусы решений", "Доступ только к разрешённым инструментам поддержки"],
      setup: "Начните с раздела помощи и изучите порядок работы с обращениями. Запрашивайте только те сведения, которые необходимы для решения вопроса.",
    }, [
      task("support.inbox", "Откройте обращения клиентов", "Работайте с заявками и ответами в рамках доступной очереди.", "/help"),
      task("support.profile", "Проверьте рабочий профиль", "Убедитесь, что контактные данные и настройки актуальны.", "/profile"),
    ], permissions, pages);
  }

  if (scopeType === "CLINIC") {
    const copy = CLINIC_ROLE_COPY[roleKey] || {
      title: "Освойте рабочий кабинет клиники",
      description: "Состав рабочего пространства определяется вашей активной ролью и серверными разрешениями.",
      benefits: ["Рабочие разделы по вашим правам", "Понятный маршрут к ежедневным задачам", "Без доступа к функциям, которые вам не назначены"],
      setup: "Начните с доступных разделов клиники и следующего действия в чек-листе.",
    };
    const ids = CLINIC_ROLE_TASKS[roleKey] || ["clinic.schedule"];
    const tasks = ids.map((id) => CLINIC_TASK_BY_ID[id]).filter(Boolean).map((item) =>
      roleKey === "cashier" && item.id === "clinic.finance"
        ? { ...item, href: "/crm/cashier", requiredPage: "cashier" }
        : item,
    );
    return withRoleCopy("clinic:" + roleKey, roleKey, roleLabel, copy, tasks, permissions, pages);
  }

  if (scopeType === "DIAGNOSTIC_CENTER") {
    const copy = DIAGNOSTIC_ROLE_COPY[roleKey] || {
      title: "Освойте рабочее пространство диагностики",
      description: "Работайте с диагностическими процессами только в пределах своей активной роли и разрешений.",
      benefits: ["Релевантная очередь задач", "Статусы исследований и результатов", "Раздельные клинические и финансовые полномочия"],
      setup: "Откройте доступную рабочую очередь и проверьте назначенные процессы.",
    };
    const tasks = roleKey.includes("finance") ? ["diagnostic.finance"]
      : roleKey.includes("quality") ? ["diagnostic.results", "diagnostic.inbox"]
        : roleKey.includes("radiologist") ? ["diagnostic.inbox", "diagnostic.results"]
          : roleKey.includes("technician") ? ["diagnostic.calendar", "diagnostic.inbox", "diagnostic.results"]
            : roleKey.includes("reception") ? ["diagnostic.inbox", "diagnostic.calendar"]
              : roleKey.includes("operator") ? ["diagnostic.inbox", "diagnostic.calendar", "diagnostic.results"]
                : ["diagnostic.profile", "diagnostic.services", "diagnostic.branches", "diagnostic.team", "diagnostic.inbox", "diagnostic.calendar", "diagnostic.results", "diagnostic.public-channel", "diagnostic.finance"];
    return withRoleCopy("diagnostic:" + roleKey, roleKey, roleLabel, copy, tasks.map((id) => DIAGNOSTIC_TASKS.find((item) => item.id === id)!).filter(Boolean), permissions, pages);
  }

  if (scopeType === "LABORATORY" || scopeType === "MEDICAL_LAB" || scopeType === "DENTAL_LAB") {
    const isMedical = roleKey.startsWith("medical_lab_") || scopeType === "MEDICAL_LAB";
    const dentalRoleKeys = new Set([
      "lab_coordinator",
      "dental_technician",
      "cad_designer",
      "ceramist",
      "orthodontic_technician",
      "qc_specialist",
      "lab_finance",
    ]);
    const isDental = roleKey.startsWith("dental_lab_") || dentalRoleKeys.has(roleKey) || scopeType === "DENTAL_LAB";
    const roleCopy = isMedical ? MEDICAL_LAB_ROLE_COPY[roleKey] : DENTAL_LAB_ROLE_COPY[roleKey];
    const copy = roleCopy || {
      title: isMedical ? "Освойте рабочее пространство медицинской лаборатории" : isDental ? "Освойте производственное пространство зуботехнической лаборатории" : "Освойте рабочее пространство лаборатории",
      description: "Рабочие очереди, этапы и доступные инструменты определяются типом лаборатории и вашими серверными разрешениями.",
      benefits: ["Назначенные заказы и рабочие статусы", "Передача результатов по процессу", "Разделение производственных и финансовых полномочий"],
      setup: "Откройте лабораторную очередь и проверьте доступные вам операции.",
    };
    let taskIds: string[];
    if (roleKey.includes("finance")) taskIds = ["lab.finance"];
    else if (roleKey.includes("quality") || roleKey.includes("qc_specialist")) taskIds = ["lab.orders", "lab.results"];
    else if (roleKey.includes("technician") || roleKey.includes("designer") || roleKey.includes("ceramist") || roleKey === "lab_coordinator") taskIds = ["lab.orders", "lab.production", "lab.results"];
    else if (roleKey.includes("validator") || roleKey.includes("doctor")) taskIds = ["lab.orders", "lab.results"];
    else if (roleKey.includes("reception")) taskIds = ["lab.orders"];
    else taskIds = ["lab.profile", "lab.services", "lab.branches", "lab.team", "lab.orders", "lab.production", "lab.results", "lab.direct-channel", "lab.finance"];
    const tasks = taskIds.map((id) => {
      const item = LAB_TASKS.find((candidate) => candidate.id === id);
      if (!item) return item;
      if (isMedical && id === "lab.direct-channel") return { ...item, href: "/medical-labs/discover" };
      if (isMedical && id === "lab.results") return { ...item, href: "/diagnostics/lab?workspace=medical-lab" };
      if (isMedical && id === "lab.orders") return { ...item, href: "/diagnostics/lab?workspace=medical-lab" };
      if (isDental && id === "lab.orders") return { ...item, href: "/diagnostics/lab?workspace=dental-lab" };
      return item;
    }).filter((item): item is RoleOnboardingTask => Boolean(item));
    return withRoleCopy((isMedical ? "medical_lab:" : isDental ? "dental_lab:" : "laboratory:") + roleKey, roleKey, roleLabel, copy, tasks, permissions, pages);
  }

  if (scopeType === "SUPPLIER" || roleKey.startsWith("supplier") || roleKey === "seller") {
    const copy = SUPPLIER_ROLE_COPY[roleKey] || SUPPLIER_ROLE_COPY.seller;
    const taskIds = roleKey.includes("seller") ? ["supplier.catalog", "supplier.orders"]
      : roleKey.includes("manager") ? ["supplier.orders", "supplier.catalog", "supplier.team"]
        : ["supplier.profile", "supplier.catalog", "supplier.orders", "supplier.team", "supplier.finance"];
    const tasks = taskIds.map((id) => SUPPLIER_TASKS.find((item) => item.id === id)!).filter(Boolean);
    return withRoleCopy("supplier:" + roleKey, roleKey, roleLabel, copy, tasks, permissions, pages);
  }

  if (scopeType === "EMPLOYER" || roleKey.startsWith("employer_")) {
    const copy = EMPLOYER_ROLE_COPY[roleKey] || EMPLOYER_ROLE_COPY.employer_owner;
    const tasks = roleKey.endsWith("viewer") ? [EMPLOYER_TASKS[1]] : [...EMPLOYER_TASKS];
    return withRoleCopy("employer:" + roleKey, roleKey, roleLabel, copy, tasks, permissions, pages);
  }

  if (scopeType === "ACADEMY" || scopeType === "LECTURER" || roleKey === "lecturer" || roleKey === "academy_owner") {
    const lecturer = roleKey === "lecturer";
    const copy = lecturer ? {
      title: "Развивайте профессиональный образовательный профиль",
      description: "Ведите доступные курсы, вебинары и взаимодействие со слушателями в рамках своей роли лектора.",
      benefits: ["Профессиональный профиль", "Курсы и учебные материалы", "Слушатели и расписание по доступу"],
      setup: "Проверьте профиль лектора и откройте список своих курсов.",
    } : {
      title: "Управляйте образовательной организацией",
      description: "Настройте академию, образовательные программы и команду в пределах разрешений.",
      benefits: ["Образовательная организация", "Курсы и слушатели", "Преподаватели и аналитика по правам"],
      setup: "Проверьте профиль академии и доступные учебные программы.",
    };
    const tasks = lecturer ? [ACADEMY_TASKS[1]] : [...ACADEMY_TASKS];
    return withRoleCopy("academy:" + roleKey, roleKey, roleLabel, copy, tasks, permissions, pages);
  }

  if (roleKey === "developer") {
    return withRoleCopy("platform_developer", roleKey, roleLabel, {
      title: "Работайте с инструментами сопровождения платформы",
      description: "Ваш кабинет объединяет доступные инструменты качества, безопасности и системного контроля. Административные полномочия суперадминистратора не подразумеваются этой ролью.",
      benefits: ["Контроль качества и системных сигналов", "Доступные инструменты безопасности", "Проверяемые действия и аудит"],
      setup: "Начните с раздела качества и затем проверьте доступные журналы и инструменты безопасности.",
    }, DEVELOPER_TASKS, permissions, pages);
  }

  if (roleKey === "user" || roleKey === "verified") {
    const isVerified = roleKey === "verified";
    return withRoleCopy("personal:" + roleKey, roleKey, roleLabel, {
      title: isVerified ? "Ваш кабинет участника DentVision" : "Начните знакомство с DentVision",
      description: isVerified
        ? "Используйте личный профиль, каталог и учебные материалы, доступные вашему аккаунту."
        : "Изучайте стоматологическую экосистему, находите услуги и материалы. Для защищённых действий платформа предложит соответствующий вход или подтверждение.",
      benefits: isVerified
        ? ["Личный профиль и профессиональная информация", "Каталог и предложения рынка", "Обучение и поиск диагностики"]
        : ["Открытый каталог экосистемы", "Обучающие материалы", "Поиск диагностических услуг"],
      setup: "Проверьте профиль и откройте один из доступных разделов экосистемы.",
    }, CONSUMER_TASKS[roleKey], permissions, pages);
  }

  const personalRole = roleKey === "patient" || roleKey === "student" || roleKey === "buyer" || roleKey === "job_seeker"
    ? roleKey
    : normalizeRole(context.effectiveRole || context.role);
  if (personalRole === "patient" || personalRole === "student" || personalRole === "buyer" || personalRole === "job_seeker") {
    const copy = {
      patient: {
        title: "Ваш личный кабинет пациента",
        description: "Здесь собраны доступные вам записи, документы и информация от подключённых организаций.",
        benefits: ["Запись в клинику", "Доступные документы и результаты", "Управление личным профилем"],
        setup: "Проверьте контактные данные и откройте личный кабинет.",
      },
      student: {
        title: "Ваш учебный кабинет",
        description: "Продолжайте обучение и отслеживайте собственный учебный прогресс.",
        benefits: ["Доступные курсы", "Учебный прогресс", "Сертификаты при наличии"],
        setup: "Проверьте профиль и откройте список доступных курсов.",
      },
      buyer: {
        title: "Ваш кабинет покупателя",
        description: "Ищите товары, сравнивайте предложения и отслеживайте собственные заказы.",
        benefits: ["Каталог поставщиков", "Покупки и заказы", "Личный профиль"],
        setup: "Проверьте профиль и посмотрите каталог товаров.",
      },
      job_seeker: {
        title: "Ваш профессиональный кабинет",
        description: "Изучайте вакансии и управляйте собственными откликами.",
        benefits: ["Вакансии", "Профессиональный профиль", "Статусы откликов"],
        setup: "Проверьте профиль и доступные вакансии.",
      },
    }[personalRole];
    return withRoleCopy("personal:" + personalRole, personalRole, roleLabel || personalRole, copy, PERSONAL_TASKS[personalRole], permissions, pages, personalRole === "patient" ? PATIENT_TOUR : GLOBAL_TOUR);
  }

  const fallbackTitle = roleLabel && roleLabel !== "member" ? "Рабочий маршрут: " + roleLabel : "Ваш кабинет DentVision";
  return withRoleCopy(
    scopeType.toLowerCase() + ":" + roleKey,
    roleKey,
    roleLabel,
    {
      title: fallbackTitle,
      description: "Состав разделов определяется активным рабочим контекстом и разрешениями, полученными от сервера. Неиспользуемые или недоступные функции не включаются в ваш маршрут.",
      benefits: ["Только релевантные рабочие разделы", "Доступ в пределах активной роли", "Персональный список следующих действий"],
      setup: "Откройте доступный рабочий раздел и выберите первое полезное действие.",
    },
    [
      task("common.profile", "Проверьте профиль", "Убедитесь, что ваши рабочие контактные данные актуальны.", "/profile", ["profile.read"]),
      task("common.help", "Откройте справочный раздел", "Здесь можно найти инструкции и обратиться в поддержку.", "/help"),
    ],
    permissions,
    pages,
  );
}

export function resolveTourSteps(
  scenario: RoleOnboardingScenario,
  hasTarget: (selector: string) => boolean,
): RoleOnboardingTourStep[] {
  return scenario.tour.filter((step) => hasTarget(step.target));
}
