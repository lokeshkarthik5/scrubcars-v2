-- The garage app's new-booking ring: which phones have its channel.
--
-- `push_devices.ring_channel` (nullable): true when the app said, as it
-- registered its token, that it has the garage app's "New bookings" Android
-- channel and ring sound. The API sends a new-booking ring there only to
-- those phones; null (any app from before, and the customer app) keeps the
-- default channel and sound, because Android hides a notification for a
-- channel the app has not made.
--
-- Numbered 0086: 0084 and 0085 belong to other open pull requests.
--
-- Purely additive: one nullable column that today's API never reads, so it
-- is safe to apply before the code that uses it is deployed. Safe to re-run.

ALTER TABLE "push_devices" ADD COLUMN IF NOT EXISTS "ring_channel" boolean;
