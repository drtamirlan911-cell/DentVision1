import { describe, expect, it } from 'vitest';
import { publicDeliveryFields, publicRatingFields } from './shopPublicFacts.js';

describe('truthful Marketplace public facts', () => {
  it('keeps an absent product or supplier rating unknown', () => {
    expect(publicRatingFields({ rating: null, reviewCount: 0 })).toEqual({
      rating: null,
      review_count: 0,
    });
    expect(publicRatingFields({})).toEqual({
      rating: null,
      review_count: 0,
    });
  });

  it('preserves recorded ratings and review counts', () => {
    expect(publicRatingFields({ rating: 4.7, reviewCount: 23 })).toEqual({
      rating: 4.7,
      review_count: 23,
    });
  });

  it('does not turn an unconfigured delivery zone into free delivery', () => {
    expect(publicDeliveryFields(null)).toEqual({
      deliveryCost: null,
      freeFrom: null,
      estimatedDays: null,
      zoneName: null,
    });
  });

  it('preserves a real configured zero-cost delivery zone', () => {
    expect(publicDeliveryFields({
      cost: 0,
      freeFrom: null,
      estimatedDays: 2,
      name: 'Алматы',
    })).toEqual({
      deliveryCost: 0,
      freeFrom: null,
      estimatedDays: 2,
      zoneName: 'Алматы',
    });
  });
});
