import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { WorkspaceRoleStart } from './WorkspaceRoleStart';

describe('WorkspaceRoleStart', () => {
  it('keeps long scoped role labels readable without horizontal overflow', () => {
    render(
      <WorkspaceRoleStart
        roleLabel="Администратор диагностического центра"
        heading="Управляйте рабочей очередью"
        description="Короткое описание следующего действия."
        steps={['Первый шаг', 'Второй шаг', 'Третий шаг']}
        compact
      />,
    );

    const roleBadge = screen.getByText('Ваша роль: Администратор диагностического центра');
    expect(roleBadge).toHaveClass('min-w-0', 'whitespace-normal', 'break-words');
    expect(roleBadge.parentElement).toHaveClass('max-w-full', 'whitespace-normal');
  });

  it('keeps compact workflow steps available but collapsed by default', () => {
    render(
      <WorkspaceRoleStart
        roleLabel="Владелец"
        heading="Управляйте компанией"
        description="Короткое описание."
        steps={['Заказы', 'Команда', 'Финансы']}
        compact
      />,
    );

    const summary = screen.getByText('Порядок работы · 3 шага');
    const details = summary.closest('details');

    expect(details).not.toHaveAttribute('open');
    fireEvent.click(summary);
    expect(details).toHaveAttribute('open');
    expect(screen.getByText('Финансы')).toBeInTheDocument();
  });

  it('shows every configured workflow step instead of truncating the route', () => {
    render(
      <WorkspaceRoleStart
        roleLabel="Менеджер лаборатории"
        heading="Обрабатывайте заказы"
        description="Полный маршрут рабочего процесса."
        steps={['Входящий заказ', 'Назначить специалиста', 'Выполнить работу', 'Проверить результат', 'Закрыть заказ']}
        compact
      />,
    )

    const summary = screen.getByText('Порядок работы · 5 шагов')
    fireEvent.click(summary)

    expect(screen.getByText('Закрыть заказ')).toBeInTheDocument()
  })

});
