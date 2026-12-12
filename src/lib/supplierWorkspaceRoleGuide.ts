export type SupplierWorkspaceRole = 'owner' | 'manager' | 'seller' | 'staff';

export interface SupplierWorkspaceRoleGuide {
  roleLabel: string;
  heading: string;
  description: string;
  steps: string[];
  actionLabel: string;
}

/**
 * Explain only the actions available to the supplier member's actual role.
 * Supplier sellers are read-only in the current workspace UI; never tell them
 * to change order status, ship orders, manage the catalogue or request payouts.
 */
export function resolveSupplierWorkspaceRoleGuide(
  role?: string | null,
): SupplierWorkspaceRoleGuide {
  const normalized = String(role || '').trim().toLowerCase();

  if (normalized === 'owner') {
    return {
      roleLabel: 'Владелец поставщика',
      heading: 'Контролируйте заказы, ассортимент и работу компании',
      description: 'Начинайте с заказов, следите за остатками и возвратами, проверяйте выплаты. Управление сотрудниками находится в разделе «Команда».',
      steps: [
        'Проверьте новые заказы и сроки отгрузки',
        'Контролируйте остатки, возвраты и выплаты',
        'Проверьте команду и актуальность профиля компании',
      ],
      actionLabel: 'Открыть заказы',
    };
  }

  if (normalized === 'manager') {
    return {
      roleLabel: 'Управляющий поставщика',
      heading: 'Организуйте обработку заказов и работу склада',
      description: 'Обрабатывайте заказы клиник, обновляйте остатки и разбирайте возвраты. В разделе «Финансы и выплаты» проверяйте расчёты; управлять составом команды может владелец.',
      steps: [
        'Откройте «Продажи» и проверьте новые заказы клиник',
        'Обновите статус заказа и оформите отгрузку',
        'Проверьте остатки, возвраты и доступные выплаты',
      ],
      actionLabel: 'Открыть заказы',
    };
  }

  if (normalized === 'seller') {
    return {
      roleLabel: 'Продавец поставщика',
      heading: 'Отслеживайте заказы и наличие товаров',
      description: 'Ваша роль позволяет просматривать сведения о заказах, каталоге и остатках. Изменение статуса заказа, оформление отгрузки, возвраты и выплаты выполняет управляющий или владелец компании.',
      steps: [
        'Откройте «Продажи» и проверьте новые заказы клиник',
        'Сверьте состав заказа, товары и остатки',
        'Передайте управляющему запрос на изменение статуса или оформление отгрузки',
      ],
      actionLabel: 'Посмотреть заказы',
    };
  }

  return {
    roleLabel: 'Сотрудник поставщика',
    heading: 'Просматривайте заказы и сведения о компании',
    description: 'Доступные вам разделы показывают заказы, каталог и остатки. Для действий, которые требуют дополнительных прав, обратитесь к владельцу или управляющему.',
    steps: [
      'Откройте нужный раздел и проверьте актуальные сведения',
      'Сверьте заказ, наличие товара и сроки',
      'Передайте ответственному сотруднику запрос на изменение данных',
    ],
    actionLabel: 'Открыть заказы',
  };
}
