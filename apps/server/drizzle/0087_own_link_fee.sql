-- Online payment fee for a garage's own customers (owner decision, 6 Dec
-- 2026). Detlio takes its normal commission on the customers it brings. When
-- a garage sends one of its OWN customers (from its Instagram, WhatsApp or
-- phone enquiries) a Detlio pay link, the online booking that comes of it is
-- charged an "online payment fee" instead: a per-garage rate, default
-- OWN_LINK_FEE_DEFAULT_BPS (300 = 3%). Rules in apps/server/src/lib/own-link.ts
-- and lib/commission.ts.
--
--   vendors.own_link_fee_bps
--                   the garage's rate in basis points (100 = 1%), 0–1000
--                   (0–10%); null means the default from the environment.
--                   Set by admin (garage editor → Team & payout), audited in
--                   admin_audit_log ('own_link_fee_changed'). Never on a
--                   public payload.
--
--   booking_intents.own_link_id / fee_kind / fee_rate_bps
--   bookings.own_link_id / fee_kind / fee_rate_bps
--                   the snapshot: which fee the booking carries and at what
--                   rate, decided when checkout opened and copied to the
--                   booking when the money lands. 'commission' (with no rate:
--                   the category rates and the free 25 apply, as before) or
--                   'own_link' (with the rate used). Never recomputed from a
--                   later setting. A reschedule carries kind and rate.
--                   own_link_id is the signed link's id, on the booking it
--                   paid for only: unique, so a link pays for one booking.
--
--   vendor_payout_items.fee_kind
--                   which of the two a payout item's `commission` figure is,
--                   so a recorded payout says "Online payment fee" for ever.
--
-- No backfill: every booking so far is 'commission' (the default). Purely
-- additive (nullable columns or columns with a constant default the old API
-- never reads, and one unique index on a column that is null everywhere).
-- Every statement is safe to re-run.

ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "own_link_fee_bps" integer;--> statement-breakpoint
ALTER TABLE "vendors" DROP CONSTRAINT IF EXISTS "vendors_own_link_fee_bps_check";--> statement-breakpoint
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_own_link_fee_bps_check"
  CHECK ("own_link_fee_bps" IS NULL OR ("own_link_fee_bps" >= 0 AND "own_link_fee_bps" <= 1000));--> statement-breakpoint

ALTER TABLE "booking_intents" ADD COLUMN IF NOT EXISTS "own_link_id" varchar(32);--> statement-breakpoint
ALTER TABLE "booking_intents" ADD COLUMN IF NOT EXISTS "fee_kind" text DEFAULT 'commission' NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_intents" ADD COLUMN IF NOT EXISTS "fee_rate_bps" integer;--> statement-breakpoint
ALTER TABLE "booking_intents" DROP CONSTRAINT IF EXISTS "booking_intents_fee_check";--> statement-breakpoint
ALTER TABLE "booking_intents" ADD CONSTRAINT "booking_intents_fee_check" CHECK (
  ("fee_kind" = 'commission' AND "fee_rate_bps" IS NULL AND "own_link_id" IS NULL)
  OR ("fee_kind" = 'own_link' AND "fee_rate_bps" >= 0 AND "fee_rate_bps" <= 1000 AND "own_link_id" IS NOT NULL)
);--> statement-breakpoint

ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "own_link_id" varchar(32);--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "fee_kind" text DEFAULT 'commission' NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "fee_rate_bps" integer;--> statement-breakpoint
-- own_link_id only on an own-link booking; a reschedule carries the kind and
-- the rate but not the id (the link paid for the chain's first booking).
ALTER TABLE "bookings" DROP CONSTRAINT IF EXISTS "bookings_fee_check";--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_fee_check" CHECK (
  ("fee_kind" = 'commission' AND "fee_rate_bps" IS NULL AND "own_link_id" IS NULL)
  OR ("fee_kind" = 'own_link' AND "fee_rate_bps" >= 0 AND "fee_rate_bps" <= 1000)
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "bookings_own_link_id_key" ON "bookings" ("own_link_id");--> statement-breakpoint

ALTER TABLE "vendor_payout_items" ADD COLUMN IF NOT EXISTS "fee_kind" text DEFAULT 'commission' NOT NULL;--> statement-breakpoint
ALTER TABLE "vendor_payout_items" DROP CONSTRAINT IF EXISTS "vendor_payout_items_fee_kind_check";--> statement-breakpoint
ALTER TABLE "vendor_payout_items" ADD CONSTRAINT "vendor_payout_items_fee_kind_check"
  CHECK ("fee_kind" IN ('commission', 'own_link'));
