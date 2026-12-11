import { describe, expect, it } from 'vitest';
import { DENTAL_LAB_BOARD_STAGES, getVisibleDentalLabBoardStages } from './dentalLabBoard';

const stages = DENTAL_LAB_BOARD_STAGES;

describe('dental-lab production board visibility', () => {
  it('matches every backend lifecycle status, including terminal cancellation', () => {
    expect(stages.map((stage) => stage.id)).toEqual([
      'pending',
      'sent',
      'in_progress',
      'try_in',
      'adjustment',
      'qc',
      'ready',
      'delivered',
      'remake',
      'delayed',
      'cancelled',
    ]);
    expect(stages.find((stage) => stage.id === 'cancelled')?.label).toBe('Отменено');
  });

  it('shows cancelled orders in the all-stages board and in their explicit filter', () => {
    const all = getVisibleDentalLabBoardStages(stages, {
      cancelled: [{ id: 'cancelled-order' }],
    });
    const selected = getVisibleDentalLabBoardStages(stages, {
      cancelled: [{ id: 'cancelled-order' }],
    }, 'cancelled');

    expect(all.map((stage) => stage.id)).toEqual(['cancelled']);
    expect(selected.map((stage) => stage.id)).toEqual(['cancelled']);
  });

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
