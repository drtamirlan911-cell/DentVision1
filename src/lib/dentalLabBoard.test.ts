import { describe, expect, it } from 'vitest';
import { getVisibleDentalLabBoardStages } from './dentalLabBoard';

const stages = [
  { id: 'pending', label: 'Новые' },
  { id: 'sent', label: 'Приняты' },
  { id: 'in_progress', label: 'В работе' },
  { id: 'qc', label: 'Контроль качества' },
] as const;

describe('dental-lab production board visibility', () => {
  it('shows only stages containing orders in the default all-stages view', () => {
    const visible = getVisibleDentalLabBoardStages(stages, {
      pending: [{ id: 'order-1' }],
      sent: [],
      in_progress: [{ id: 'order-2' }, { id: 'order-3' }],
      qc: [],
    });

    expect(visible.map((stage) => stage.id)).toEqual(['pending', 'in_progress']);
  });

  it('returns no empty columns when the production queue has no orders', () => {
    const visible = getVisibleDentalLabBoardStages(stages, {
      pending: [],
      sent: [],
      in_progress: [],
      qc: [],
    });

    expect(visible).toEqual([]);
  });

  it('keeps an explicitly selected empty stage visible with its empty-state message', () => {
    const visible = getVisibleDentalLabBoardStages(stages, {
      pending: [{ id: 'order-1' }],
      sent: [],
      in_progress: [],
      qc: [],
    }, 'qc');

    expect(visible.map((stage) => stage.id)).toEqual(['qc']);
  });

  it('ignores an unknown selected stage instead of inventing a board column', () => {
    const visible = getVisibleDentalLabBoardStages(stages, {}, 'archived');

    expect(visible).toEqual([]);
  });
});
