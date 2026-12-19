-- A price range for an on-inspection service (Partner 1.0.1, P-09): the
-- garage's rough price may be a range, "Approx ₹1,500–₹4,000 · price after
-- inspection", instead of one figure.
--
--   services.approx_price_max
--                   the top of the range, in rupees, numeric(10, 2) like
--                   `approx_price` (0073) and every other service price;
--                   `approx_price` stays the bottom ("From"). Null is no
--                   range (one approx price, or none). A guide only, like
--                   `approx_price`: never charged and never read by any money
--                   rule. What a booking charges is unchanged: the inspection
--                   fee (`price`), or nothing.
--
-- The CHECKs: the top is above the bottom when both are set (the API stores
-- an equal pair as one price, with no top), and there is no top without a
-- bottom. Written only for on_inspection by the API, like `approx_price`.
--
-- Purely additive: a nullable column the API in production never reads.
-- Every statement is safe to re-run.

ALTER TABLE "services" ADD COLUMN IF NOT EXISTS "approx_price_max" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "services" DROP CONSTRAINT IF EXISTS "services_approx_price_max_check";--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_approx_price_max_check"
  CHECK ("approx_price_max" IS NULL OR "approx_price" IS NULL OR "approx_price_max" > "approx_price");--> statement-breakpoint
ALTER TABLE "services" DROP CONSTRAINT IF EXISTS "services_approx_price_max_needs_min_check";--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_approx_price_max_needs_min_check"
  CHECK ("approx_price_max" IS NULL OR "approx_price" IS NOT NULL);
