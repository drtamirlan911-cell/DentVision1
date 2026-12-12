export interface RatingSource {
  rating?: number | null;
  reviewCount?: number | null;
}

export function publicRatingFields(source: RatingSource): {
  rating: number | null;
  review_count: number;
} {
  const rating = typeof source.rating === 'number' && Number.isFinite(source.rating)
    ? source.rating
    : null;
  const reviewCount = typeof source.reviewCount === 'number'
    && Number.isSafeInteger(source.reviewCount)
    && source.reviewCount >= 0
    ? source.reviewCount
    : 0;

  return { rating, review_count: reviewCount };
}

export interface DeliveryZoneFacts {
  cost: number;
  freeFrom: number | null;
  estimatedDays: number | null;
  name: string;
}

export function publicDeliveryFields(zone: DeliveryZoneFacts | null | undefined): {
  deliveryCost: number | null;
  freeFrom: number | null;
  estimatedDays: number | null;
  zoneName: string | null;
} {
  if (!zone) {
    return {
      deliveryCost: null,
      freeFrom: null,
      estimatedDays: null,
      zoneName: null,
    };
  }

  return {
    deliveryCost: zone.cost,
    freeFrom: zone.freeFrom,
    estimatedDays: zone.estimatedDays,
    zoneName: zone.name,
  };
}
