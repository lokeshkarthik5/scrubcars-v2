-- Enquiries, part B (modules/enquiry-channels; ENQUIRIES-SPEC.md, 6 Dec 2026):
-- a garage connects its own Instagram (DMs and comments) and WhatsApp
-- Business (coexistence) so enquiries arrive by themselves, replies go out
-- from Detlio, the AI reads them (a per-garage switch) and automatic replies
-- run. Rules in apps/server/src/lib/enquiry-channels.ts and
-- lib/enquiry-automations.ts; Meta's side in lib/meta-graph.ts and
-- lib/meta-webhooks.ts.
--
--   vendors.enquiries_enabled      the pilot switch: admin turns Enquiries on
--                                  per garage (audited); off by default, so
--                                  ENQUIRIES=on alone shows nothing
--   vendors.enquiry_ai_enabled     the garage's "Detlio reads my messages"
--                                  switch (on by default)
--
--   garage_channel_connections     one per garage and channel (instagram,
--                                  whatsapp): the account's ids, its token
--                                  (AES-256-GCM, META_TOKEN_KEY; never in
--                                  clear), its state and its last error. One
--                                  Instagram account or WhatsApp number is
--                                  attached to one garage at a time
--   meta_webhook_events            every signed webhook Meta sends, kept
--                                  until it is processed (in the background,
--                                  retried by the ops sweep), then cleared
--                                  after 14 days
--   meta_connect_handoffs          a 10-minute, one-time code that lets the
--                                  garage app open the WhatsApp connect page in
--                                  the phone's browser without a sign-in
--                                  there (only its SHA-256 is kept)
--   meta_data_deletions            Meta's data-deletion requests and what
--                                  became of them (the status page)
--   garage_enquiry_automations     a garage's automatic replies: on/off, its
--                                  own words, settings (no row: the default)
--   garage_enquiry_automation_sends
--                                  one row per automatic send, claimed before
--                                  it is sent, unique per enquiry + rule +
--                                  ref, so nothing is ever sent twice
--   garage_enquiries               the contact's keys on a channel: the
--                                  Instagram-scoped id (IGSID), the WhatsApp
--                                  business-scoped user id and wa_id
--   garage_enquiry_messages        Meta's extras on a message: the comment and
--                                  post it was on, the comment a reply
--                                  answers, when its delivery status last
--                                  moved, and the pay link a system line sent
--
-- Purely additive: today's API never reads any of it, and everything is
-- behind ENQUIRIES=on, GARAGE_BOOK=on and the garage's own switch. Applied by
-- scripts/migrate.sh, one transaction per file. Every statement is safe to
-- re-run.

-- ─── The pilot switch and the AI switch ──────────────────────────────────────

ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "enquiries_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "enquiry_ai_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint

-- ─── Connected accounts ──────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "garage_channel_connections" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "vendor_id" uuid NOT NULL,
  "channel" text NOT NULL,
  "status" text NOT NULL,
  -- Instagram: the professional account's id. WhatsApp: the phone number id.
  "external_account_id" varchar(64),
  "ig_username" varchar(64),
  -- Instagram accounts the login gave access to, while the garage picks one.
  "account_choices" jsonb,
  "client_business_id" varchar(64),
  "waba_id" varchar(64),
  "business_id" varchar(64),
  "display_phone" varchar(32),
  "verified_name" varchar(120),
  "on_business_app" boolean,
  "platform_type" varchar(32),
  -- Who signed in at Meta (the deauthorize and data-deletion callbacks name them).
  "meta_user_id" varchar(64),
  -- v1.<key id>.<iv>.<tag>.<ciphertext>, lib/token-crypto.ts.
  "token_ciphertext" text,
  "pin_ciphertext" text,
  -- WhatsApp utility templates: name → { status, category, id }.
  "templates" jsonb,
  "connected_by" uuid,
  "connected_at" timestamp with time zone,
  "disconnected_at" timestamp with time zone,
  "last_event_at" timestamp with time zone,
  "last_error_code" varchar(64),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "garage_channel_connections_vendor_id_vendors_id_fk"
    FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id")
    ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "garage_channel_connections_connected_by_users_id_fk"
    FOREIGN KEY ("connected_by") REFERENCES "public"."users"("id")
    ON DELETE set null ON UPDATE no action,
  CONSTRAINT "garage_channel_connections_channel_check" CHECK ("channel" IN ('instagram', 'whatsapp')),
  CONSTRAINT "garage_channel_connections_status_check"
    CHECK ("status" IN ('choosing', 'connected', 'needs_reconnect', 'disconnected')),
  -- A live connection has its account and its token; a disconnected one keeps neither.
  CONSTRAINT "garage_channel_connections_live_check" CHECK (
    ("status" = 'disconnected' AND "token_ciphertext" IS NULL AND "pin_ciphertext" IS NULL)
    OR ("status" = 'choosing' AND "token_ciphertext" IS NOT NULL AND "account_choices" IS NOT NULL)
    OR ("status" IN ('connected', 'needs_reconnect') AND "token_ciphertext" IS NOT NULL AND "external_account_id" IS NOT NULL)),
  CONSTRAINT "garage_channel_connections_whatsapp_check"
    CHECK ("channel" <> 'whatsapp' OR "status" = 'disconnected' OR "waba_id" IS NOT NULL)
);--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "garage_channel_connections_vendor_channel_key"
  ON "garage_channel_connections" ("vendor_id", "channel");--> statement-breakpoint

-- One Instagram account or WhatsApp number on one garage at a time.
CREATE UNIQUE INDEX IF NOT EXISTS "garage_channel_connections_account_key"
  ON "garage_channel_connections" ("channel", "external_account_id")
  WHERE "status" <> 'disconnected' AND "external_account_id" IS NOT NULL;--> statement-breakpoint

-- The deauthorize and data-deletion callbacks find a person's connections.
CREATE INDEX IF NOT EXISTS "garage_channel_connections_meta_user_idx"
  ON "garage_channel_connections" ("meta_user_id") WHERE "meta_user_id" IS NOT NULL;--> statement-breakpoint

-- WhatsApp's account_update and template webhooks name the WABA.
CREATE INDEX IF NOT EXISTS "garage_channel_connections_waba_idx"
  ON "garage_channel_connections" ("waba_id") WHERE "waba_id" IS NOT NULL;--> statement-breakpoint

-- ─── Meta's webhooks, kept until processed ──────────────────────────────────

CREATE TABLE IF NOT EXISTS "meta_webhook_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "object" text NOT NULL,
  "payload" jsonb NOT NULL,
  "signature_verified" boolean NOT NULL,
  "received_at" timestamp with time zone DEFAULT now() NOT NULL,
  -- Set while one run works on it; another run takes it over after 5 minutes.
  "claimed_at" timestamp with time zone,
  "processed_at" timestamp with time zone,
  "attempts" integer DEFAULT 0 NOT NULL,
  "error_code" varchar(64),
  CONSTRAINT "meta_webhook_events_object_check" CHECK ("object" IN ('instagram', 'whatsapp_business_account')),
  CONSTRAINT "meta_webhook_events_signed_check" CHECK ("signature_verified"),
  CONSTRAINT "meta_webhook_events_attempts_check" CHECK ("attempts" >= 0)
);--> statement-breakpoint

-- The retry sweep: what is still to do, oldest first.
CREATE INDEX IF NOT EXISTS "meta_webhook_events_pending_idx"
  ON "meta_webhook_events" ("received_at") WHERE "processed_at" IS NULL;--> statement-breakpoint

-- The clean-up of processed ones.
CREATE INDEX IF NOT EXISTS "meta_webhook_events_processed_idx"
  ON "meta_webhook_events" ("processed_at") WHERE "processed_at" IS NOT NULL;--> statement-breakpoint

-- ─── One-time codes for the WhatsApp connect page ───────────────────────────

CREATE TABLE IF NOT EXISTS "meta_connect_handoffs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  -- SHA-256 of the code, hex. The code itself is never kept.
  "token_hash" varchar(64) NOT NULL,
  "vendor_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "channel" text DEFAULT 'whatsapp' NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "used_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "meta_connect_handoffs_vendor_id_vendors_id_fk"
    FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id")
    ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "meta_connect_handoffs_user_id_users_id_fk"
    FOREIGN KEY ("user_id") REFERENCES "public"."users"("id")
    ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "meta_connect_handoffs_channel_check" CHECK ("channel" IN ('whatsapp')),
  CONSTRAINT "meta_connect_handoffs_hash_check" CHECK ("token_hash" ~ '^[0-9a-f]{64}$')
);--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "meta_connect_handoffs_token_hash_key"
  ON "meta_connect_handoffs" ("token_hash");--> statement-breakpoint

-- ─── Meta's data-deletion requests ──────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "meta_data_deletions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "confirmation_code" varchar(40) NOT NULL,
  "app" text NOT NULL,
  -- SHA-256 of Meta's user id, hex: enough to answer the status page.
  "meta_user_hash" varchar(64) NOT NULL,
  "connections" integer DEFAULT 0 NOT NULL,
  "messages_deleted" integer DEFAULT 0 NOT NULL,
  "requested_at" timestamp with time zone DEFAULT now() NOT NULL,
  "completed_at" timestamp with time zone,
  CONSTRAINT "meta_data_deletions_app_check" CHECK ("app" IN ('instagram', 'whatsapp'))
);--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "meta_data_deletions_code_key"
  ON "meta_data_deletions" ("confirmation_code");--> statement-breakpoint

-- ─── Automatic replies ──────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "garage_enquiry_automations" (
  "vendor_id" uuid NOT NULL,
  "key" text NOT NULL,
  "enabled" boolean NOT NULL,
  "text" varchar(1000),
  "settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "updated_by" uuid,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "garage_enquiry_automations_pkey" PRIMARY KEY ("vendor_id", "key"),
  CONSTRAINT "garage_enquiry_automations_vendor_id_vendors_id_fk"
    FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id")
    ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "garage_enquiry_automations_updated_by_users_id_fk"
    FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id")
    ON DELETE set null ON UPDATE no action,
  CONSTRAINT "garage_enquiry_automations_key_check" CHECK ("key" IN
    ('closed_hours', 'price_comment', 'follow_up_nudge', 'booking_confirmation', 'day_before_reminder', 'thanks')),
  CONSTRAINT "garage_enquiry_automations_text_check"
    CHECK ("text" IS NULL OR char_length(btrim("text")) BETWEEN 1 AND 1000)
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "garage_enquiry_automation_sends" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "vendor_id" uuid NOT NULL,
  "enquiry_id" uuid NOT NULL,
  "key" text NOT NULL,
  -- What it was for: a comment id, a job id, a day, a booking id…
  "ref" varchar(128) NOT NULL,
  "status" text DEFAULT 'claimed' NOT NULL,
  "error_code" varchar(64),
  "message_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "garage_enquiry_automation_sends_vendor_id_vendors_id_fk"
    FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id")
    ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "garage_enquiry_automation_sends_enquiry_id_garage_enquiries_id_fk"
    FOREIGN KEY ("enquiry_id") REFERENCES "public"."garage_enquiries"("id")
    ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "garage_enquiry_automation_sends_message_id_fk"
    FOREIGN KEY ("message_id") REFERENCES "public"."garage_enquiry_messages"("id")
    ON DELETE set null ON UPDATE no action,
  CONSTRAINT "garage_enquiry_automation_sends_key_check" CHECK ("key" IN
    ('closed_hours', 'price_comment', 'follow_up_nudge', 'booking_confirmation', 'day_before_reminder', 'thanks')),
  CONSTRAINT "garage_enquiry_automation_sends_status_check"
    CHECK ("status" IN ('claimed', 'sent', 'skipped', 'failed'))
);--> statement-breakpoint

-- Claimed once: a second run, or a webhook delivered twice, finds the row.
CREATE UNIQUE INDEX IF NOT EXISTS "garage_enquiry_automation_sends_once_key"
  ON "garage_enquiry_automation_sends" ("enquiry_id", "key", "ref");--> statement-breakpoint

-- The caps: what went to this enquiry lately.
CREATE INDEX IF NOT EXISTS "garage_enquiry_automation_sends_recent_idx"
  ON "garage_enquiry_automation_sends" ("enquiry_id", "created_at");--> statement-breakpoint

-- ─── The contact's keys on a channel ────────────────────────────────────────

ALTER TABLE "garage_enquiries" ADD COLUMN IF NOT EXISTS "ig_user_id" varchar(64);--> statement-breakpoint
ALTER TABLE "garage_enquiries" ADD COLUMN IF NOT EXISTS "wa_user_id" varchar(64);--> statement-breakpoint
ALTER TABLE "garage_enquiries" ADD COLUMN IF NOT EXISTS "wa_id" varchar(20);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "garage_enquiries_vendor_ig_user_idx"
  ON "garage_enquiries" ("vendor_id", "ig_user_id") WHERE "ig_user_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "garage_enquiries_vendor_wa_user_idx"
  ON "garage_enquiries" ("vendor_id", "wa_user_id") WHERE "wa_user_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "garage_enquiries_vendor_wa_id_idx"
  ON "garage_enquiries" ("vendor_id", "wa_id") WHERE "wa_id" IS NOT NULL;--> statement-breakpoint

-- The automations' sweeps: open channel enquiries by their last message in.
CREATE INDEX IF NOT EXISTS "garage_enquiries_last_inbound_idx"
  ON "garage_enquiries" ("last_inbound_at")
  WHERE "last_inbound_at" IS NOT NULL AND "deleted_at" IS NULL;--> statement-breakpoint

-- ─── Meta's extras on a message ─────────────────────────────────────────────

ALTER TABLE "garage_enquiry_messages" ADD COLUMN IF NOT EXISTS "comment_id" varchar(64);--> statement-breakpoint
ALTER TABLE "garage_enquiry_messages" ADD COLUMN IF NOT EXISTS "media_id" varchar(64);--> statement-breakpoint
ALTER TABLE "garage_enquiry_messages" ADD COLUMN IF NOT EXISTS "reply_to_comment_id" varchar(64);--> statement-breakpoint
ALTER TABLE "garage_enquiry_messages" ADD COLUMN IF NOT EXISTS "reply_kind" text;--> statement-breakpoint
ALTER TABLE "garage_enquiry_messages" ADD COLUMN IF NOT EXISTS "status_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "garage_enquiry_messages" ADD COLUMN IF NOT EXISTS "pay_link_id" varchar(32);--> statement-breakpoint
ALTER TABLE "garage_enquiry_messages" ADD COLUMN IF NOT EXISTS "client_id" varchar(64);--> statement-breakpoint

ALTER TABLE "garage_enquiry_messages" DROP CONSTRAINT IF EXISTS "garage_enquiry_messages_reply_kind_check";--> statement-breakpoint
ALTER TABLE "garage_enquiry_messages" ADD CONSTRAINT "garage_enquiry_messages_reply_kind_check"
  CHECK ("reply_kind" IS NULL OR "reply_kind" IN ('dm', 'private_reply', 'public_reply', 'template'));--> statement-breakpoint

-- A comment's private reply goes once: the reply that names it.
CREATE INDEX IF NOT EXISTS "garage_enquiry_messages_reply_to_idx"
  ON "garage_enquiry_messages" ("vendor_id", "reply_to_comment_id", "reply_kind")
  WHERE "reply_to_comment_id" IS NOT NULL;--> statement-breakpoint

-- A booking paid through a pay link finds the enquiry that sent it.
CREATE INDEX IF NOT EXISTS "garage_enquiry_messages_pay_link_idx"
  ON "garage_enquiry_messages" ("pay_link_id") WHERE "pay_link_id" IS NOT NULL;--> statement-breakpoint

-- A reply resent with no signal is one message.
CREATE UNIQUE INDEX IF NOT EXISTS "garage_enquiry_messages_client_key"
  ON "garage_enquiry_messages" ("enquiry_id", "client_id") WHERE "client_id" IS NOT NULL;
