-- Enquiries, part A (modules/enquiries; ENQUIRIES-SPEC.md, 6 Dec 2026): one
-- inbox in Garage Book for every enquiry a garage gets. In part A they are
-- typed in by hand (a call, a walk-in, a referral) or brought in from an
-- Excel or CSV list; part B (0088) adds Instagram and WhatsApp messages into
-- the same two tables.
--
--   garage_enquiries          one person asking about a job
--     source                  where it came from: instagram_dm,
--                             instagram_comment, whatsapp (a connected
--                             account, part B, or typed in / shared from the
--                             phone's WhatsApp), call, walk_in, referral,
--                             other (typed in), shared (sent to Detlio from
--                             another app's share sheet, part B), import
--     status                  new, replied, follow_up, booked or lost (with a
--                             lost_reason: price, quiet, area, other)
--     contact_name … note     what the garage knows: a name, a 10-digit phone,
--                             an Instagram handle (part B), the car, the
--                             service and when they want it, a note
--     follow_up_at            when to follow up; follow_up_sent_at says the
--                             reminder went (the pending-digest cron's
--                             sweep claims the row by setting it)
--     assigned_user_id        who follows up: a seat (they get the push) or
--     assigned_member_id      one of the garage's people (no login), never both
--     garage_customer_id,     what it became: the garage's own customer and
--     garage_job_id,          job ("At the garage"), or a Detlio booking
--     booking_id              (part B links one)
--     ai_fields               what the AI read from the messages (part B)
--     last_message_at …       the inbox's order and the stats' first reply
--     seen_at                 null while it is new to the garage (the red dot)
--     client_id               made on the phone: a resend adds nothing
--
--   garage_enquiry_messages   the thread: in part A only internal notes and
--                             system lines ("Booked Sat 13 Dec, 9:00 by
--                             Ravi"); part B adds the customer's messages and
--                             the garage's replies (external_id dedupes
--                             webhooks, one per garage)
--
--   garage_jobs               three new columns. holds_detlio_slot: a job
--                             booked from an enquiry "at the garage" takes its
--                             time away from Detlio customers too (it is
--                             counted with the bookings in
--                             bookings.repository.ts listCapacityHolders),
--                             for duration_mins (15–720). enquiry_id: the
--                             enquiry it came from. Every other walk-in keeps
--                             false and never touches Detlio slots.
--
-- Purely additive: today's API never reads these, so it is safe to apply
-- before the code that uses it is deployed (the code is also behind
-- ENQUIRIES=on and GARAGE_BOOK=on). Applied by scripts/migrate.sh, one
-- transaction per file. Every statement is safe to re-run.

CREATE TABLE IF NOT EXISTS "garage_enquiries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "vendor_id" uuid NOT NULL,
  "source" text NOT NULL,
  "status" text DEFAULT 'new' NOT NULL,
  "lost_reason" text,
  "contact_name" varchar(80),
  "phone" varchar(10),
  "handle" varchar(64),
  "car" varchar(60),
  "service" varchar(80),
  "wanted" varchar(80),
  "note" varchar(500),
  "follow_up_at" timestamp with time zone,
  "follow_up_sent_at" timestamp with time zone,
  "assigned_user_id" uuid,
  "assigned_member_id" uuid,
  "garage_customer_id" uuid,
  "garage_job_id" uuid,
  "booking_id" uuid,
  "ai_fields" jsonb,
  "last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_inbound_at" timestamp with time zone,
  "first_reply_at" timestamp with time zone,
  "seen_at" timestamp with time zone,
  "client_id" varchar(64),
  "created_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "deleted_at" timestamp with time zone,
  CONSTRAINT "garage_enquiries_vendor_id_vendors_id_fk"
    FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id")
    ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "garage_enquiries_assigned_user_id_users_id_fk"
    FOREIGN KEY ("assigned_user_id") REFERENCES "public"."users"("id")
    ON DELETE set null ON UPDATE no action,
  CONSTRAINT "garage_enquiries_assigned_member_id_garage_team_members_id_fk"
    FOREIGN KEY ("assigned_member_id") REFERENCES "public"."garage_team_members"("id")
    ON DELETE set null ON UPDATE no action,
  CONSTRAINT "garage_enquiries_garage_customer_id_garage_customers_id_fk"
    FOREIGN KEY ("garage_customer_id") REFERENCES "public"."garage_customers"("id")
    ON DELETE set null ON UPDATE no action,
  CONSTRAINT "garage_enquiries_garage_job_id_garage_jobs_id_fk"
    FOREIGN KEY ("garage_job_id") REFERENCES "public"."garage_jobs"("id")
    ON DELETE set null ON UPDATE no action,
  CONSTRAINT "garage_enquiries_booking_id_bookings_id_fk"
    FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id")
    ON DELETE set null ON UPDATE no action,
  CONSTRAINT "garage_enquiries_created_by_users_id_fk"
    FOREIGN KEY ("created_by") REFERENCES "public"."users"("id")
    ON DELETE set null ON UPDATE no action,
  CONSTRAINT "garage_enquiries_source_check" CHECK ("source" IN
    ('instagram_dm', 'instagram_comment', 'whatsapp', 'call', 'walk_in', 'referral', 'other', 'import', 'shared')),
  CONSTRAINT "garage_enquiries_status_check" CHECK ("status" IN ('new', 'replied', 'follow_up', 'booked', 'lost')),
  -- A reason only on a lost one.
  CONSTRAINT "garage_enquiries_lost_reason_check" CHECK (
    "lost_reason" IS NULL OR ("status" = 'lost' AND "lost_reason" IN ('price', 'quiet', 'area', 'other'))),
  CONSTRAINT "garage_enquiries_phone_check" CHECK ("phone" IS NULL OR "phone" ~ '^[0-9]{10}$'),
  -- A seat or one of the garage's people, never both.
  CONSTRAINT "garage_enquiries_assignee_check" CHECK ("assigned_user_id" IS NULL OR "assigned_member_id" IS NULL),
  CONSTRAINT "garage_enquiries_client_id_check" CHECK ("client_id" IS NULL OR char_length("client_id") BETWEEN 8 AND 64)
);--> statement-breakpoint

-- The inbox: a garage's enquiries by status, latest first.
CREATE INDEX IF NOT EXISTS "garage_enquiries_vendor_status_last_idx"
  ON "garage_enquiries" ("vendor_id", "status", "last_message_at" DESC);--> statement-breakpoint

-- Follow-ups still to send, per garage (Home's "to follow up", due today).
CREATE INDEX IF NOT EXISTS "garage_enquiries_vendor_follow_up_idx"
  ON "garage_enquiries" ("vendor_id", "follow_up_at") WHERE "follow_up_sent_at" IS NULL;--> statement-breakpoint

-- The cron's sweep reads every garage's due follow-ups at once.
CREATE INDEX IF NOT EXISTS "garage_enquiries_follow_up_due_idx"
  ON "garage_enquiries" ("follow_up_at")
  WHERE "follow_up_sent_at" IS NULL AND "follow_up_at" IS NOT NULL AND "deleted_at" IS NULL;--> statement-breakpoint

-- "Already in your enquiries": the duplicate check by phone.
CREATE INDEX IF NOT EXISTS "garage_enquiries_vendor_phone_idx"
  ON "garage_enquiries" ("vendor_id", "phone") WHERE "phone" IS NOT NULL;--> statement-breakpoint

-- A phone resending an add with no signal adds it once.
CREATE UNIQUE INDEX IF NOT EXISTS "garage_enquiries_vendor_client_key"
  ON "garage_enquiries" ("vendor_id", "client_id") WHERE "client_id" IS NOT NULL;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "garage_enquiry_messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "vendor_id" uuid NOT NULL,
  "enquiry_id" uuid NOT NULL,
  "direction" text NOT NULL,
  "channel" text NOT NULL,
  "kind" text NOT NULL,
  "body" varchar(4096) NOT NULL,
  "external_id" varchar(255),
  "sent_by_user_id" uuid,
  "automation_key" varchar(64),
  "status" text DEFAULT 'sent' NOT NULL,
  "error_code" varchar(64),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "garage_enquiry_messages_vendor_id_vendors_id_fk"
    FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id")
    ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "garage_enquiry_messages_enquiry_id_garage_enquiries_id_fk"
    FOREIGN KEY ("enquiry_id") REFERENCES "public"."garage_enquiries"("id")
    ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "garage_enquiry_messages_sent_by_user_id_users_id_fk"
    FOREIGN KEY ("sent_by_user_id") REFERENCES "public"."users"("id")
    ON DELETE set null ON UPDATE no action,
  CONSTRAINT "garage_enquiry_messages_direction_check" CHECK ("direction" IN ('in', 'out')),
  CONSTRAINT "garage_enquiry_messages_channel_check" CHECK ("channel" IN ('instagram', 'whatsapp', 'note')),
  CONSTRAINT "garage_enquiry_messages_kind_check" CHECK ("kind" IN ('text', 'comment', 'media', 'auto', 'system')),
  CONSTRAINT "garage_enquiry_messages_status_check"
    CHECK ("status" IN ('received', 'sent', 'delivered', 'read', 'failed')),
  CONSTRAINT "garage_enquiry_messages_body_check" CHECK (char_length(btrim("body")) BETWEEN 1 AND 4096)
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "garage_enquiry_messages_enquiry_idx"
  ON "garage_enquiry_messages" ("enquiry_id", "created_at");--> statement-breakpoint

-- A webhook delivered twice is one message (part B).
CREATE UNIQUE INDEX IF NOT EXISTS "garage_enquiry_messages_vendor_external_key"
  ON "garage_enquiry_messages" ("vendor_id", "external_id") WHERE "external_id" IS NOT NULL;--> statement-breakpoint

-- ─── Jobs booked from an enquiry hold their Detlio slot ─────────────────────

ALTER TABLE "garage_jobs" ADD COLUMN IF NOT EXISTS "holds_detlio_slot" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "garage_jobs" ADD COLUMN IF NOT EXISTS "duration_mins" integer;--> statement-breakpoint
ALTER TABLE "garage_jobs" ADD COLUMN IF NOT EXISTS "enquiry_id" uuid;--> statement-breakpoint

ALTER TABLE "garage_jobs" DROP CONSTRAINT IF EXISTS "garage_jobs_enquiry_id_garage_enquiries_id_fk";--> statement-breakpoint
ALTER TABLE "garage_jobs" ADD CONSTRAINT "garage_jobs_enquiry_id_garage_enquiries_id_fk"
  FOREIGN KEY ("enquiry_id") REFERENCES "public"."garage_enquiries"("id")
  ON DELETE set null ON UPDATE no action;--> statement-breakpoint

ALTER TABLE "garage_jobs" DROP CONSTRAINT IF EXISTS "garage_jobs_duration_check";--> statement-breakpoint
ALTER TABLE "garage_jobs" ADD CONSTRAINT "garage_jobs_duration_check"
  CHECK ("duration_mins" IS NULL OR "duration_mins" BETWEEN 15 AND 720);--> statement-breakpoint

-- A job that holds a Detlio slot says for how long.
ALTER TABLE "garage_jobs" DROP CONSTRAINT IF EXISTS "garage_jobs_holds_slot_check";--> statement-breakpoint
ALTER TABLE "garage_jobs" ADD CONSTRAINT "garage_jobs_holds_slot_check"
  CHECK (NOT "holds_detlio_slot" OR "duration_mins" IS NOT NULL);--> statement-breakpoint

-- The capacity read (listCapacityHolders): a garage's slot-holding jobs by time.
CREATE INDEX IF NOT EXISTS "garage_jobs_vendor_holds_slot_idx"
  ON "garage_jobs" ("vendor_id", "scheduled_at") WHERE "holds_detlio_slot";
