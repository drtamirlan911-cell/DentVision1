import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Input, Select, Textarea } from './Input';

afterEach(cleanup);

describe('shared form field accessibility', () => {
  it('connects an input error to the field and announces it politely', () => {
    render(<Input label="Название" error="Укажите название" />);
    const field = screen.getByLabelText('Название');
    const error = screen.getByText('Укажите название');

    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field.getAttribute('aria-describedby')).toBe(error.id);
    expect(error).toHaveAttribute('role', 'status');
    expect(error).toHaveAttribute('aria-live', 'polite');
  });

  it('connects textarea and select errors to their respective fields', () => {
    render(
      <>
        <Textarea label="Комментарий" error="Добавьте комментарий" />
        <Select
          label="Статус"
          error="Выберите статус"
          options={[{ value: 'active', label: 'Активен' }]}
        />
      </>,
    );

    const textarea = screen.getByLabelText('Комментарий');
    const select = screen.getByRole('combobox', { name: 'Статус' });
    const textareaError = screen.getByText('Добавьте комментарий');
    const selectError = screen.getByText('Выберите статус');

    expect(textarea).toHaveAttribute('aria-invalid', 'true');
    expect(textarea.getAttribute('aria-describedby')).toBe(textareaError.id);
    expect(select).toHaveAttribute('aria-invalid', 'true');
    expect(select.getAttribute('aria-describedby')).toBe(selectError.id);
  });
});
