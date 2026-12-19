-- Monthly plans, sold at the garage only (Partner 1.0.1, P-12; Garage Book,
-- modules/garage-book/garage-book-plans.*). "Monthly wash club: 4 Foam
-- washes a month for ₹1,599". The garage makes a plan, sells it to one of its
-- own customers at the counter (cash or UPI, taken by the garage; Detlio
-- takes no money and there is no online payment), and ticks off one wash on
-- a job. Never sold to a Detlio customer (that would go round Detlio).
--
--   garage_plans                 the garage's plans. `active` false: not on
--                                sale now (kept for what was sold);
--                                `deleted_at`: archived, gone from the list.
--                                `service_id`: optional link to the garage's
--                                own service, the wash it covers.
--
--   garage_plan_subscriptions    one sale: a plan for one calendar month
--                                (IST) of one own customer. period_start is
--                                the 1st of the month 00:00 IST and
--                                period_end the next 1st (exclusive). No
--                                auto-renew: the garage sells it again for
--                                the next month. visits_total and
--                                price_paise are copied from the plan at the
--                                sale, so editing the plan never changes
--                                what was sold. paid_via upi or cash: the
--                                sale is money taken that day in Garage
--                                Book's takings (created_at), unless
--                                cancelled (cancelled_at, only while no wash
--                                is used: a sale made by mistake). One live
--                                sale per plan, customer and month.
--
--   garage_plan_redemptions      one wash used: the job it was used on
--                                (unique, so one plan wash per job). Deleted
--                                when the job is cancelled, and with the job
--                                (cascade), which gives the wash back.
--
--   garage_jobs.payment_method   gains 'plan': a job paid with a plan wash,
--                                its lines priced 0, so nothing is due.
--
-- Money in paise, as everywhere in Garage Book. Purely additive: today's API
-- never reads these tables and never writes 'plan', so it is safe to apply
-- before the code that uses them is deployed (the code is also behind
-- GARAGE_BOOK=on). Every statement is safe to re-run.

CREATE TABLE IF NOT EXISTS "garage_plans" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "vendor_id" uuid NOT NULL,
  "name" varchar(80) NOT NULL,
  "service_id" uuid,
  "visits_per_period" smallint NOT NULL,
  "price_paise" integer NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "deleted_at" timestamp with time zone,
  CONSTRAINT "garage_plans_vendor_id_vendors_id_fk"
    FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id")
    ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "garage_plans_service_id_services_id_fk"
    FOREIGN KEY ("service_id") REFERENCES "public"."services"("id")
    ON DELETE set null ON UPDATE no action,
  CONSTRAINT "garage_plans_name_check" CHECK (char_length(btrim("name")) BETWEEN 1 AND 80),
  CONSTRAINT "garage_plans_visits_check" CHECK ("visits_per_period" BETWEEN 1 AND 31),
  CONSTRAINT "garage_plans_price_check" CHECK ("price_paise" BETWEEN 100 AND 10000000)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "garage_plans_vendor_idx" ON "garage_plans" USING btree ("vendor_id");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "garage_plan_subscriptions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "vendor_id" uuid NOT NULL,
  "plan_id" uuid NOT NULL,
  "garage_customer_id" uuid NOT NULL,
  "period_start" timestamp with time zone NOT NULL,
  "period_end" timestamp with time zone NOT NULL,
  "visits_total" smallint NOT NULL,
  "price_paise" integer NOT NULL,
  "paid_via" text NOT NULL,
  "created_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "cancelled_at" timestamp with time zone,
  CONSTRAINT "garage_plan_subscriptions_vendor_id_vendors_id_fk"
    FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id")
    ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "garage_plan_subscriptions_plan_id_garage_plans_id_fk"
    FOREIGN KEY ("plan_id") REFERENCES "public"."garage_plans"("id")
    ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "garage_plan_subscriptions_garage_customer_id_garage_customers_id_fk"
    FOREIGN KEY ("garage_customer_id") REFERENCES "public"."garage_customers"("id")
    ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "garage_plan_subscriptions_created_by_users_id_fk"
    FOREIGN KEY ("created_by") REFERENCES "public"."users"("id")
    ON DELETE set null ON UPDATE no action,
  CONSTRAINT "garage_plan_subscriptions_period_check" CHECK ("period_end" > "period_start"),
  CONSTRAINT "garage_plan_subscriptions_visits_check" CHECK ("visits_total" BETWEEN 1 AND 31),
  CONSTRAINT "garage_plan_subscriptions_price_check" CHECK ("price_paise" BETWEEN 100 AND 10000000),
  CONSTRAINT "garage_plan_subscriptions_paid_via_check" CHECK ("paid_via" IN ('upi', 'cash'))
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "garage_plan_subscriptions_customer_idx"
  ON "garage_plan_subscriptions" USING btree ("garage_customer_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "garage_plan_subscriptions_vendor_created_idx"
  ON "garage_plan_subscriptions" USING btree ("vendor_id", "created_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "garage_plan_subscriptions_live_key"
  ON "garage_plan_subscriptions" USING btree ("plan_id", "garage_customer_id", "period_start")
  WHERE "cancelled_at" IS NULL;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "garage_plan_redemptions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "subscription_id" uuid NOT NULL,
  "garage_job_id" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "garage_plan_redemptions_subscription_id_garage_plan_subscriptions_id_fk"
    FOREIGN KEY ("subscription_id") REFERENCES "public"."garage_plan_subscriptions"("id")
    ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "garage_plan_redemptions_garage_job_id_garage_jobs_id_fk"
    FOREIGN KEY ("garage_job_id") REFERENCES "public"."garage_jobs"("id")
    ON DELETE cascade ON UPDATE no action
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "garage_plan_redemptions_job_key"
  ON "garage_plan_redemptions" USING btree ("garage_job_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "garage_plan_redemptions_subscription_idx"
  ON "garage_plan_redemptions" USING btree ("subscription_id");--> statement-breakpoint

ALTER TABLE "garage_jobs" DROP CONSTRAINT IF EXISTS "garage_jobs_payment_check";--> statement-breakpoint
ALTER TABLE "garage_jobs" ADD CONSTRAINT "garage_jobs_payment_check"
  CHECK ("payment_method" IN ('upi', 'cash', 'later', 'plan'));
