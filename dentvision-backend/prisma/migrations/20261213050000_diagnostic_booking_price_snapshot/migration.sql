-- Price is captured at booking time so a later catalogue edit cannot
-- rewrite the amount owed by an existing walk-in/public customer.
ALTER TABLE "diagnostic_bookings"
  ADD COLUMN IF NOT EXISTS "price_minor_snapshot" BIGINT;

COMMENT ON COLUMN "diagnostic_bookings"."price_minor_snapshot" IS
  'Immutable KZT minor-unit price captured at booking creation. Null for legacy bookings with no trustworthy historical price.';
