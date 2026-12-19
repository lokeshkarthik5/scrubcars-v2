-- The weekly "finish your profile" push to a garage's owner (Partner 1.0.1,
-- lib/profile-nudge.ts, POST /ops/profile-nudges). When the last one was
-- sent, so a garage gets at most one every 7 days however often the timer
-- calls the route. Null: never sent. Claimed (set) before the push goes, in
-- one UPDATE that re-checks the 7 days, so two runs at once send one.
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "profile_nudge_sent_at" timestamp with time zone;
