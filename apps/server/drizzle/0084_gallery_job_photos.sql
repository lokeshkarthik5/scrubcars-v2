-- Job photos from the gallery (owner-approved, 5 Dec 2026). The front, back
-- and other checklist angles could only be taken with the camera, as proof
-- the photo is of this car on this job. A garage may now pick them from the
-- phone's gallery too, under two rules the server holds (lib/gallery-photo.ts):
--
--   - the photo was taken on the job's day (from the day before, for a car
--     left overnight) and not after today: read on the phone from the date
--     the camera stamps inside the photo, before it is shrunk for upload.
--     A photo with no such date (a screenshot, a WhatsApp forward) is refused;
--   - the same photo is not used twice, on this job or another of the garage's.
--
--   job_photos.source       'camera' or 'gallery'; null for every row before
--                           this, and for clients that do not say (camera).
--                           The Detlio team sees "From gallery" on a booking.
--   job_photos.taken_at     when the camera says the gallery photo was taken
--                           (India time when the photo carries no zone).
--   job_photos.fingerprint  the photo's own camera stamp (date, sub-second,
--                           make, model) and file size, so the garage picking
--                           the same gallery photo again is caught without
--                           reading the image. Not
--                           unique: a photo deleted and picked again is fine,
--                           and the service decides what counts as reuse.
--
-- Purely additive: nullable columns the old API never reads, and a small
-- partial index. Every statement is safe to re-run.

ALTER TABLE "job_photos" ADD COLUMN IF NOT EXISTS "source" text CHECK ("source" IN ('camera', 'gallery'));--> statement-breakpoint
ALTER TABLE "job_photos" ADD COLUMN IF NOT EXISTS "taken_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "job_photos" ADD COLUMN IF NOT EXISTS "fingerprint" varchar(200);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "job_photos_fingerprint_idx" ON "job_photos" ("fingerprint") WHERE "fingerprint" IS NOT NULL;
