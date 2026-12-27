export interface RoleOnboardingTourStep {
  target: string;
  title: string;
  description: string;
}

export const PATIENT_TOUR: readonly RoleOnboardingTourStep[] = [
  { target: "[data-onboarding='patient-overview']", title: "Ваш личный кабинет", description: "Здесь собраны основные сведения и быстрый переход к доступным действиям пациента." },
  { target: "[data-onboarding='patient-navigation']", title: "Разделы пациента", description: "Переключайтесь между записями, документами, результатами и настройками доступа. Состав разделов зависит от доступных вам данных." },
  { target: "[data-onboarding='patient-content']", title: "Содержимое выбранного раздела", description: "Здесь отображаются только данные, доступные вашему аккаунту. Если клиника ещё не передала информацию, раздел покажет, что делать дальше." },
];

export const GLOBAL_TOUR: readonly RoleOnboardingTourStep[] = [
  { target: "[data-onboarding='workspace-switcher']", title: "Ваш рабочий контекст", description: "Здесь видно активную организацию, роль и выбранный рабочий контекст. При наличии нескольких пространств переключайтесь только на нужное." },
  { target: "[data-onboarding='workspace-navigation']", title: "Навигация по доступным разделам", description: "Список разделов зависит от активного контекста и выданных разрешений. Отсутствие пункта означает, что он не входит в текущий доступ." },
  { target: "[data-onboarding='workspace-main']", title: "Рабочая область", description: "Основные задачи выполняются здесь. Начните с следующего пункта персонального чек-листа." },
  { target: "[data-onboarding='workspace-context']", title: "Контекст и помощь AI", description: "Откройте контекстную панель для дополнительных сведений и доступных инструментов." },
];


export const CLINIC_TOUR: readonly RoleOnboardingTourStep[] = [
  ...GLOBAL_TOUR.slice(0, 2),
  { target: "[data-onboarding='clinic-schedule']", title: "Расписание клиники", description: "Здесь команда координирует приём, доступность специалистов и рабочие записи." },
  { target: "[data-onboarding='clinic-schedule-navigation']", title: "Режимы расписания", description: "Переключайтесь между расписанием и другими доступными очередями приёма." },
  { target: "[data-onboarding='clinic-schedule-controls']", title: "Период и фильтры", description: "Выберите дату, период и врача, чтобы найти нужную запись." },
  { target: "[data-onboarding='clinic-patient-directory']", title: "Пациентская база", description: "Открывайте список пациентов только в пределах назначений и разрешений вашей роли." },
];

export const CLINIC_CASHIER_TOUR: readonly RoleOnboardingTourStep[] = [
  ...GLOBAL_TOUR.slice(0, 2),
  { target: "[data-onboarding='clinic-cashier']", title: "Финансовый кабинет", description: "Здесь выполняются разрешённые кассовые и финансовые операции клиники." },
  { target: "[data-onboarding='clinic-cashier-navigation']", title: "Разделы кассы", description: "Переходите к доступным очередям и финансовым операциям." },
  { target: "[data-onboarding='clinic-cashier-ledger']", title: "Платежи и задолженности", description: "Перед проведением операции проверьте сумму, основание и текущий статус оплаты." },
];

export const DIAGNOSTIC_TOUR: readonly RoleOnboardingTourStep[] = [
  ...GLOBAL_TOUR.slice(0, 2),
  { target: "[data-onboarding='diagnostic-workspace']", title: "Кабинет диагностического центра", description: "Рабочее пространство объединяет исследования, услуги и доступные организационные процессы." },
  { target: "[data-onboarding='diagnostic-navigation']", title: "Разделы диагностики", description: "Состав разделов зависит от роли: оператор видит очередь, клинический специалист — назначенные исследования, финансовый сотрудник — расчёты." },
  { target: "[data-onboarding='diagnostic-operations']", title: "Рабочая область", description: "Здесь выполняются разрешённые действия по заказам, исследованиям и передаче результатов." },
];

export const MEDICAL_LAB_TOUR: readonly RoleOnboardingTourStep[] = [
  ...GLOBAL_TOUR.slice(0, 2),
  { target: "[data-onboarding='medical-lab-workspace']", title: "Кабинет медицинской лаборатории", description: "Здесь ведутся заказы на исследования, образцы, выполнение анализов и передача результатов на валидацию." },
  { target: "[data-onboarding='medical-lab-direct-intakes']", title: "Самостоятельные обращения", description: "Лаборатория может принимать прямые обращения без направления клиники там, где этот процесс доступен и разрешён." },
  { target: "[data-onboarding='medical-lab-orders']", title: "Очередь исследований", description: "Здесь отображаются заказы и статусы выполнения в активном рабочем контексте." },
];

export const DENTAL_LAB_TOUR: readonly RoleOnboardingTourStep[] = [
  ...GLOBAL_TOUR.slice(0, 2),
  { target: "[data-onboarding='dental-lab-workspace']", title: "Производственный кабинет", description: "Здесь ведутся зуботехнические заказы, исполнители, сроки и передача готовых работ." },
  { target: "[data-onboarding='dental-lab-production-navigation']", title: "Этапы производства", description: "Переключайтесь между этапами и статусами заказа в пределах своей специальности." },
  { target: "[data-onboarding='dental-lab-production']", title: "Производственная доска", description: "Отслеживайте ход работ по этапам и определяйте следующий производственный шаг." },
];

export const SUPPLIER_TOUR: readonly RoleOnboardingTourStep[] = [
  ...GLOBAL_TOUR.slice(0, 2),
  { target: "[data-onboarding='supplier-workspace']", title: "Независимый кабинет поставщика", description: "Компания управляет собственным каталогом, наличием и продажами; работа не ограничивается закупками клиник." },
  { target: "[data-onboarding='supplier-catalog']", title: "Каталог предложений", description: "Поддерживайте актуальные карточки и наличие, чтобы покупатели могли находить товары через маркетплейс." },
  { target: "[data-onboarding='supplier-sales']", title: "Продажи и заказы", description: "Просматривайте заказы, поступившие от клиник и покупателей через доступные каналы." },
];

export const EMPLOYER_TOUR: readonly RoleOnboardingTourStep[] = [
  ...GLOBAL_TOUR.slice(0, 2),
  { target: "[data-onboarding='employer-workspace']", title: "Кабинет работодателя", description: "Ведите вакансии и подбор специалистов в рабочем пространстве своей организации." },
  { target: "[data-onboarding='employer-vacancies']", title: "Вакансии компании", description: "Проверяйте активные вакансии и управляйте публикациями в пределах прав." },
  { target: "[data-onboarding='employer-candidate-pipeline']", title: "Воронка кандидатов", description: "Отслеживайте отклики и этапы найма по выбранной вакансии." },
];

export const ACADEMY_TOUR: readonly RoleOnboardingTourStep[] = [
  ...GLOBAL_TOUR.slice(0, 2),
  { target: "[data-onboarding='academy-workspace']", title: "Кабинет академии", description: "Здесь управляют образовательными программами, публикациями и процессом обучения." },
  { target: "[data-onboarding='academy-courses-and-learners']", title: "Курсы и учащиеся", description: "Переходите к каталогу курсов и зачислениям. Доступные действия зависят от роли и разрешений." },
];

