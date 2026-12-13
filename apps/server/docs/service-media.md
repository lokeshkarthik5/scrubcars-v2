# Service photos and videos: setup

Garages (from their own app) and admin add up to 3 photos and one video of at
most 60 seconds to each service. Customers see them on the garage page. Admin
can also make a sample picture with AI for a service that has no real photo;
it shows only in the admin and garage editors, never to customers.

Photos already work: they use R2, like every other upload. **Video uses that
same public bucket.** It is on whenever `R2_BUCKET` is set, and off (no slot,
video routes 404) when photo storage is off. **AI pictures** stay switched off
until `OPENAI_API_KEY` is in the Vercel environment of the API
(`api.detlio.com`). Keys go in Vercel only, never in git or a chat.

Migration `0033_service_media` (new columns only) is applied by CI on merge.
This change adds no migration.

## 1. Video: an MP4 and a poster in R2

Each service video is two files next to that service's photos:

- `vendors/<vendorId>/services/<serviceId>/<uuid>.mp4` — H.264, at most 60
  seconds and 40 MB
- `vendors/<vendorId>/services/<serviceId>/<uuid>.jpg` — a poster, at most 2 MB

The website and admin accept only an MP4 the browser can already play, and
they grab the poster themselves. The garage app re-encodes the phone's video
to H.264 and grabs the poster before the upload. That re-encode is a native
module, so the garage app needs a new store build before a phone can upload a
video. Playback in the customer app does not.

There is nothing to turn on in Cloudflare Stream, and no webhook. Leave the
old `CLOUDFLARE_STREAM_*` and `CLOUDFLARE_ACCOUNT_ID` variables empty if they
are still on the API project. The bucket's existing CORS rule for photo
uploads covers these PUTs (content types `video/mp4` and `image/jpeg`).

Customers play the MP4 on tap. The file is public, the same way a service
photo is. Repair-quote clips stay in the private docs bucket; this does not
move them.

## 2. AI sample pictures: OpenAI

1. platform.openai.com → *API keys* → create a key for the Detlio project
   (the same key as the AI descriptions, if that is already set up). Make sure
   the project has billing and image generation enabled.
2. Set it as `OPENAI_API_KEY` and redeploy the API.
3. Optional: `AI_IMAGE_MODEL` (default `chatgpt-image-latest`, OpenAI's name
   for the ChatGPT image model) and `AI_PICTURES_PER_HOUR` (default 20 presses
   per admin per hour; each press makes two pictures, about ₹8).

What is sent to OpenAI: the admin's description (pre-filled from the service
name and category; email addresses, phone numbers and number plates are
removed) plus a fixed style line. Nothing about customers or bookings.

## 3. R2: clear unused AI pictures

The two options wait under `ai-temp/` in the bucket until admin picks one;
the picked one is copied out and both are removed. Options of a sheet closed
without picking stay behind, so add one lifecycle rule: R2 → the bucket →
*Settings* → *Object lifecycle rules* → *Add rule*: prefix `ai-temp/`, delete
objects **1 day** after upload.

## Privacy

Every upload needs the tick "No number plates or faces can be read, or the
owner agreed". The API refuses an upload without it (`MEDIA_CONSENT_REQUIRED`),
including the video's upload links, so nothing is written to the bucket first,
and stores when it was given. AI pictures are never shown to customers: the
API leaves them out of every customer response, and a service without the
garage's own photos shows its category icon instead. Admin still sees them,
tagged "Sample", in its editor.

## Tests

The E2E suite never reaches OpenAI: `AI_FAKE=1` in `apps/e2e/.env.e2e`. The
API refuses to start with it set in production. Service videos in that suite
go to its own bucket.
