-- Staff leave / delete-account requests (owner-approved, 5 Dec 2026): a
-- garage staff login's "Leave this garage" and "Delete my account" stop
-- happening at once and become requests the Detlio team approves in admin,
-- like the owner's "Close my garage" (0066, garage_closure_requests). Rules
-- in apps/server/src/modules/account-exit.
--
--   account_exit_requests   one row per request; a new request after a
--                           cancel or a decline is a new row.
--     user_id               the staff login that asked (never the garage's
--                           owner: the owner closes the garage instead).
--     vendor_id             the garage they asked from. A leave request is
--                           about this garage; a delete request is about the
--                           whole login, and shows on this garage's admin page.
--     kind                  'leave' (leave this garage, keep the login) or
--                           'delete' (delete the login: the same anonymise as
--                           a customer's own delete, lib/account-deletion.ts).
--                           Text + CHECK, like the rest.
--     reason                why, in their words (3–500 characters, as 0066).
--     status                open (waiting for Detlio), cancelled (the person
--                           took it back), approved (Detlio did it), declined
--                           (Detlio said no, with a note). Text + CHECK.
--     cancelled_at          when the person cancelled; set exactly when cancelled.
--     team_note             Decline's note; the person reads it word for word.
--                           Set exactly when declined.
--     decided_by/_at        who approved or declined (the signed-in admin's
--                           name) and when; set exactly when approved or declined.
--                           admin_audit_log keeps every decision as well.
--
--   One open request per person, kind and garage (the partial unique index
--   below), and one open delete request per person whatever the garage: the
--   login goes once.
--
-- Purely additive (a new table the old API never reads). Every statement is
-- safe to re-run.

CREATE TABLE IF NOT EXISTS "account_exit_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
  "vendor_id" uuid NOT NULL REFERENCES "vendors" ("id") ON DELETE CASCADE,
  "kind" text NOT NULL,
  "reason" varchar(500) NOT NULL,
  "status" text DEFAULT 'open' NOT NULL,
  "cancelled_at" timestamp with time zone,
  "team_note" varchar(500),
  "decided_by" varchar(100),
  "decided_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "account_exit_requests_kind_check" CHECK ("kind" IN ('leave', 'delete')),
  CONSTRAINT "account_exit_requests_status_check" CHECK ("status" IN ('open', 'cancelled', 'approved', 'declined')),
  CONSTRAINT "account_exit_requests_reason_check" CHECK (char_length(btrim("reason")) BETWEEN 3 AND 500),
  CONSTRAINT "account_exit_requests_cancelled_check" CHECK (("status" = 'cancelled') = ("cancelled_at" IS NOT NULL)),
  CONSTRAINT "account_exit_requests_decided_check" CHECK (
    ("status" IN ('approved', 'declined')) = ("decided_at" IS NOT NULL AND "decided_by" IS NOT NULL)
  ),
  CONSTRAINT "account_exit_requests_note_check" CHECK (
    ("status" = 'declined') = ("team_note" IS NOT NULL AND char_length(btrim("team_note")) >= 1)
  )
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "account_exit_requests_open_key"
  ON "account_exit_requests" ("user_id", "vendor_id", "kind") WHERE "status" = 'open';--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "account_exit_requests_open_delete_key"
  ON "account_exit_requests" ("user_id") WHERE "status" = 'open' AND "kind" = 'delete';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "account_exit_requests_vendor_status_idx"
  ON "account_exit_requests" ("vendor_id", "status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "account_exit_requests_status_created_idx"
  ON "account_exit_requests" ("status", "created_at");
