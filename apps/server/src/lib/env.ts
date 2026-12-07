import 'dotenv/config'
import { isDataResetEnabled } from './data-reset.js'
import { parseDailyCap } from './refund-sending.js'
import { isAutoCancelOn, parseResponseMinutes } from './response-deadline.js'
import { parseOwnLinkDefaultBps, readOwnLinkSecret } from './own-link.js'
import { isPushConfigured } from './push.js'
import { readReviewLoginEnv } from './review-login.js'
import { readAppConfigEnv } from './app-config.js'
import { parsePhotosRequired, parseRequiredGarages } from './job-photo-standards.js'
import { parseConditionCheckEnabled } from './condition-check.js'
import type { GeoProviderName } from './geo/types.js'

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`)
  }
  return value
}

/**
 * Whether to fake the payment gateway instead of calling Razorpay.
 *
 * Checkout is online-only: a booking is only ever written by verifyPayment,
 * which means an automated test cannot create one without either hitting the
 * real gateway or standing in for it. This flag does the latter — see
 * lib/razorpay.ts, where it mints `order_e2e_*` order ids locally and accepts
 * exactly those ids at signature-verification time. Every other order id still
 * goes through the real HMAC check.
 *
 * It is refused outright in production rather than merely defaulting off, so
 * that a leaked value in a deploy environment fails the boot instead of
 * quietly making every payment free.
 */
function readFakePaymentsFlag(): boolean {
  const enabled = process.env.E2E_FAKE_PAYMENTS === '1'

  if (enabled && process.env.NODE_ENV === 'production') {
    throw new Error(
      'E2E_FAKE_PAYMENTS is set in production. This disables payment ' +
        'signature verification and must never be enabled outside tests.'
    )
  }

  return enabled
}

/**
 * A test-only switch that stands in for an outside service (STREAM_FAKE,
 * AI_FAKE). Refused in production for the same reason as E2E_FAKE_PAYMENTS:
 * a leaked value in a deploy environment must fail the boot, not quietly
 * stop videos reaching Stream, put the same sentence on every garage's
 * services or hand every admin the same test picture.
 */
/** META_GRAPH_VERSION: "v27.0" style, else v27.0. */
function readGraphVersion(raw: string | undefined): string {
  const value = raw?.trim() ?? ''
  return /^v\d{2,3}\.\d$/.test(value) ? value : 'v27.0'
}

/**
 * META_TOKEN_KEY (and, while rotating, META_TOKEN_KEY_PREVIOUS): base64 of
 * exactly 32 bytes each. The first is the one new tokens are sealed with.
 * Empty when the current key is missing or malformed (the channels are off).
 */
function readTokenKeys(current: string | undefined, previous: string | undefined): Buffer[] {
  const read = (raw: string | undefined) => {
    const text = raw?.trim() ?? ''
    if (!text) return null
    const key = Buffer.from(text, 'base64')
    return key.length === 32 ? key : null
  }
  const first = read(current)
  if (!first) return []
  const second = read(previous)
  return second ? [first, second] : [first]
}

/**
 * A whole number above zero from the environment, else the default. A value
 * that isn't one (a typo, "120/h") is refused loudly at boot and the default
 * used, rather than becoming NaN and silently letting everything through.
 */
export function readPositiveInt(name: string, fallback: number, raw = process.env[name]): number {
  const text = raw?.trim() ?? ''
  if (!text) return fallback
  const value = Number(text)
  if (!Number.isInteger(value) || value <= 0) {
    console.warn(`[env] ${name} must be a whole number above 0; using ${fallback}`)
    return fallback
  }
  return value
}

function readTestFake(name: string, what: string): boolean {
  const enabled = process.env[name] === '1'

  if (enabled && process.env.NODE_ENV === 'production') {
    throw new Error(`${name} is set in production. It ${what} and must never be enabled outside tests.`)
  }

  return enabled
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  databaseUrl: requireEnv('DATABASE_URL'),
  e2eFakePayments: readFakePaymentsFlag(),
  jwtSecret:
    process.env.JWT_SECRET ??
    (process.env.NODE_ENV === 'production'
      ? requireEnv('JWT_SECRET')
      : 'dev-jwt-secret-change-me'),
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN ?? '15m',
  refreshTokenExpiresDays: Number(
    process.env.REFRESH_TOKEN_EXPIRES_DAYS ?? '30'
  ),
  /**
   * Origins allowed to call this API with credentials.
   *
   * Each frontend is its own deployment on its own host and calls this API
   * directly, so every one of them needs a seat here — including the three
   * local dev ports (users 3000, vendors 3001, admin 3002).
   *
   * The session cookies stay SameSite=Lax and host-only on the API domain:
   * detlio.com, vendor.detlio.com, admin.detlio.com and api.detlio.com share
   * the registrable domain detlio.com, which makes these requests same-site,
   * so Lax cookies are sent without needing SameSite=None.
   *
   * Preview deployments are the exception — *.vercel.app is on the Public
   * Suffix List, so each preview URL is a different site and its cookies would
   * be dropped. Previews route through their own app's /api/v1 proxy instead,
   * which is why no *.vercel.app origin is listed here.
   */
  corsOrigin: process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean)
    : [
        'http://localhost:3000',
        'http://localhost:3001',
        'http://localhost:3002',
        'https://detlio.com',
        'https://www.detlio.com',
        'https://vendor.detlio.com',
        'https://admin.detlio.com',
      ],
  smsApiKey: process.env.SMS,
  // ─── Ops alerts ────────────────────────────────────────────────────────────
  // A Telegram bot that posts booking events (new paid booking, refund due,
  // decline, cancel, reschedule) into the Detlio team's group. Both unset —
  // as in development, E2E and previews — turns alerts off and nothing else
  // changes. The token is a password for the bot: Production only.
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN,
  telegramOpsChatId: process.env.TELEGRAM_OPS_CHAT_ID,
  // Alerts go out from the Production deployment only, whatever else is set:
  // a preview, `vercel env pull` or a local .env holding the token must never
  // post test bookings to the real team. OPS_ALERTS=on overrides that for a
  // deliberate local test.
  vercelEnv: process.env.VERCEL_ENV,
  opsAlertsForced: process.env.OPS_ALERTS === 'on',
  // How many test alerts (admin → Alerts → Send test alert) each admin may
  // send an hour. A test posts to the real team chat, so a stuck button or a
  // script must hit a wall.
  telegramTestRateLimit: Number(process.env.TELEGRAM_TEST_RATE_LIMIT ?? '5'),
  // Back up all garages (admin → Garages): requests each admin may make an
  // hour. A backup reads every sheet a page at a time (about 50 requests for
  // every garage today), so this leaves room for many backups and for years
  // of growth, and still stops a script left looping.
  backupRateLimit: Number(process.env.BACKUP_RATE_LIMIT ?? '2000'),
  // ─── Browser notifications (Web Push, lib/push.ts, 0044) ──────────────────
  // Garages hear about new bookings and customers about theirs through the
  // browser's own notifications (free). One VAPID key pair for the API,
  // made once with `bunx web-push generate-vapid-keys` (docs/push-
  // notifications.md): the public key goes to browsers when they subscribe,
  // the private key signs every send and lives only in the Vercel
  // environment. VAPID_SUBJECT is how a push service can reach us
  // (mailto:support@detlio.com). Any of the three unset — as in development
  // and previews — and notifications are off: every push route but /config
  // is a 404, the apps hide the Notifications screens and nothing is sent.
  vapidPublicKey: process.env.VAPID_PUBLIC_KEY?.trim() || undefined,
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY?.trim() || undefined,
  vapidSubject: process.env.VAPID_SUBJECT?.trim() || undefined,
  // E2E only: sends are recorded in memory instead of reaching a push
  // service (lib/web-push.ts), so the suite can switch the feature on with a
  // public key alone. Refused in production.
  pushFake: readTestFake('PUSH_FAKE', 'records browser notifications instead of sending them'),
  // ─── App-store reviewer login (lib/review-login.ts) ────────────────────────
  // Apple and Google sign in to test the native apps and cannot get our SMS.
  // Two dedicated accounts (a customer and a garage, on their own phone
  // numbers, never anyone's real one) take a fixed code instead, on the
  // native sign-in route only:
  //   REVIEW_LOGIN_CUSTOMER_PHONE   10 digits, the customer app's reviewer
  //   REVIEW_LOGIN_GARAGE_PHONE     10 digits, the garage app's reviewer
  //   REVIEW_LOGIN_CODE_HASH        from `bun run --cwd apps/server review-login:hash`
  // Any of the three missing or malformed and the feature is fully off. The
  // accounts must already exist: this never creates one. Production only.
  reviewLogin: readReviewLoginEnv(process.env),
  // ─── Native app notifications (lib/expo-push.ts, 0067) ─────────────────────
  // Phones with the Expo apps get the same notifications as browsers, sent
  // through Expo's push service (no Apple or Firebase key on this server).
  // The access token is created in the Expo dashboard (Account settings →
  // Access tokens) with "Enhanced push security" switched on for the project,
  // so a leaked device token alone cannot push to our users. Unset — as in
  // development, E2E and previews — and device notifications are off: the
  // device routes are a 404 and nothing is read or sent. PUSH_FAKE (above)
  // records device sends in memory instead of calling Expo.
  expoPushAccessToken: process.env.EXPO_PUSH_ACCESS_TOKEN?.trim() || undefined,
  // ─── Forced update (lib/app-config.ts, GET /app-config) ───────────────────
  // What the Expo apps are told when they start: the oldest version still
  // allowed, the newest release and where to get it. One variable per app
  // (CUSTOMER / GARAGE), platform (IOS / ANDROID) and kind:
  //   APP_MIN_VERSION_CUSTOMER_IOS=1.2.0    below this, the app must update
  //   APP_LATEST_VERSION_CUSTOMER_IOS=1.3.0 optional, shown as "newest"
  //   APP_STORE_URL_CUSTOMER_IOS=https://apps.apple.com/app/id…
  // …and the same for CUSTOMER_ANDROID, GARAGE_IOS and GARAGE_ANDROID.
  // Unset (or not a version / https address) means no update is required,
  // so a server without them never locks anyone out.
  appConfig: readAppConfigEnv(process.env),
  // ─── Meta Conversions API (lib/meta-capi.ts) ──────────────────────────────
  // A paid booking is reported to Meta as one Purchase event from the
  // server, beside the customer app's Pixel and under the same event id, but
  // only when the customer accepted marketing cookies (the verify call's
  // `marketing` block). No name, phone, email or address is ever sent. The
  // token is a system user's Conversions API access token: unset — as in
  // development, E2E and previews — and nothing is sent. Even with it set,
  // only the Production deployment sends (VERCEL_ENV=production, never with
  // an E2E fake on), so set it in the Vercel PRODUCTION environment only.
  metaCapiToken: process.env.META_CAPI_TOKEN?.trim() || undefined,
  // The Pixel (dataset) the events go to: the customer app's own.
  metaPixelId: process.env.META_PIXEL_ID?.trim() || '891710590692874',
  // Events Manager → Test events code (TEST12345). While set, every event
  // shows there as a test and counts for nothing. Remove it after testing.
  metaCapiTestCode: process.env.META_CAPI_TEST_CODE?.trim() || undefined,
  // ─── Crash reporting ───────────────────────────────────────────────────────
  // Sentry's project key for this API. Unset — as in development, E2E and
  // previews — and nothing is reported or even loaded (see lib/monitoring.ts).
  // Set it in the Production environment only.
  sentryDsn: process.env.SENTRY_DSN || undefined,
  // Shared secret an outside scheduler sends (Authorization: Bearer …) to run
  // timed jobs like the pending-booking nudge. Under 32 characters counts as
  // unset, which switches the endpoint off (404). Named as Vercel Cron names
  // it, so moving to Vercel's own cron later needs no change.
  cronSecret:
    (process.env.CRON_SECRET?.length ?? 0) >= 32 ? process.env.CRON_SECRET : undefined,
  adminUsername: process.env.ADMIN_USERNAME ?? 'admin',
  adminPassword:
    process.env.ADMIN_PASSWORD ??
    (process.env.NODE_ENV === 'production'
      ? requireEnv('ADMIN_PASSWORD')
      : 'admin'),
  adminTokenExpiresIn: process.env.ADMIN_TOKEN_EXPIRES_IN ?? '12h',
  isDev: (process.env.NODE_ENV ?? 'development') !== 'production',
  razorpayKeyId: process.env.RAZORPAY_KEY_ID,
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET,
  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET,
  // Cloudflare R2 (S3-compatible) for vendor photos
  r2AccountId: process.env.R2_ACCOUNT_ID,
  r2AccessKeyId: process.env.R2_ACCESS_KEY_ID,
  r2SecretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  r2Bucket: process.env.R2_BUCKET,
  // The private bucket for garage documents (owner ID, bank proof, the
  // signed agreement; modules/vendor-documents, docs/garage-documents.md).
  // Same account and keys as R2_BUCKET, but a bucket with no public access
  // at all: files are only read through five-minute presigned links made
  // for the garage's owner seat or a super-admin. Unset — as in development
  // and previews — and garage documents are off: their routes are 404, the
  // garage portal and admin hide the section, and no garage shows the
  // documents-checked step of Silver (0063): nobody can reach Silver or Gold.
  r2DocsBucket: process.env.R2_DOCS_BUCKET?.trim() || undefined,
  // Overrides the derived Cloudflare endpoint. Unset in every real
  // environment; the E2E stack points it at a local MinIO, which speaks the
  // same S3 API, so upload flows are exercised for real instead of asserting
  // a STORAGE_NOT_CONFIGURED 503.
  r2Endpoint: process.env.R2_ENDPOINT,
  // Public base URL the bucket is served from (e.g. https://cdn.detlio.com)
  r2PublicBaseUrl: process.env.R2_PUBLIC_BASE_URL?.replace(/\/+$/, ''),
  r2MaxPhotosPerVendor: Number(process.env.R2_MAX_PHOTOS_PER_VENDOR ?? '10'),
  // Photos per service (and per package). Small by design: the details popup
  // shows them in a single row.
  r2MaxImagesPerService: Number(process.env.R2_MAX_IMAGES_PER_SERVICE ?? '3'),
  r2UploadUrlTtlSeconds: Number(process.env.R2_UPLOAD_URL_TTL_SECONDS ?? '120'),
  // ─── Service videos (Cloudflare Stream) ────────────────────────────────────
  // Garages and admin add a 60-second video per service; Stream stores it,
  // encodes it for adaptive playback up to Full HD and calls our webhook when
  // it is ready (lib/stream.ts, docs/service-media.md). Video is off — the
  // slot is hidden and its routes are 404 — unless all four are set. The
  // token needs Stream:Edit on the account and nothing else. Production (and
  // Preview, if previews should take videos) only; never in git.
  cloudflareAccountId: process.env.CLOUDFLARE_ACCOUNT_ID || undefined,
  cloudflareStreamApiToken: process.env.CLOUDFLARE_STREAM_API_TOKEN || undefined,
  // The `<code>` in https://customer-<code>.cloudflarestream.com, where
  // Stream serves posters and playback.
  cloudflareStreamCustomerCode: process.env.CLOUDFLARE_STREAM_CUSTOMER_CODE || undefined,
  // The secret Stream returns when the webhook is registered; it signs every
  // webhook (Webhook-Signature) and nothing unsigned is believed.
  cloudflareStreamWebhookSecret: process.env.CLOUDFLARE_STREAM_WEBHOOK_SECRET || undefined,
  // E2E only: uploads land on this API's own fake endpoint and nothing ever
  // reaches Cloudflare. A spec fires the webhook itself, signed with the
  // secret above (apps/e2e/support/stream.ts).
  streamFake: readTestFake('STREAM_FAKE', 'sends video uploads to a fake endpoint instead of Cloudflare Stream'),
  // Where the fake endpoint is reached from the browser. E2E only.
  streamFakeBaseUrl: (process.env.STREAM_FAKE_BASE_URL ?? 'http://localhost:8080').replace(/\/+$/, ''),

  // ─── AI (OpenAI) ───────────────────────────────────────────────────────────
  // Every AI feature in Detlio goes through OpenAI with this one key: service
  // descriptions ("Write with AI", lib/ai.ts) and sample pictures for a
  // service with no real photo (lib/ai-images.ts), both admin only. Unset — as
  // in development, E2E and previews — and the features are off: the admin
  // panel hides their buttons (GET /admin/ai/config says { describe: false,
  // pictures: false }) and the picture routes are 404. The key lives in the
  // Vercel environment only, never in code or git.
  openaiApiKey: process.env.OPENAI_API_KEY || undefined,
  // Which model writes the text. An env value so it can be changed without a
  // release.
  aiTextModel: process.env.AI_TEXT_MODEL?.trim() || 'gpt-5.5',
  // Which model reads photos and PDFs for the garage import. Must take image
  // and PDF input and structured output. Same reason for an env value.
  aiVisionModel: process.env.AI_VISION_MODEL?.trim() || 'gpt-5.5',
  // "Write with AI" calls per admin per hour. Each one is a paid request, and
  // the editor's "Fill all empty descriptions" makes one per service.
  aiDescribeRateLimit: Number(process.env.AI_DESCRIBE_RATE_LIMIT ?? '60'),
  // Garage imports per admin per hour (photos, PDFs and Tally files alike).
  // A photo read is the dearest AI request Detlio makes; onboarding a
  // handful of garages an hour is far below this.
  aiImportRateLimit: Number(process.env.AI_IMPORT_RATE_LIMIT ?? '30'),
  // OpenAI's alias for the ChatGPT image model. Lokesh can pin a dated model
  // here without a deploy of new code.
  aiImageModel: process.env.AI_IMAGE_MODEL || 'chatgpt-image-latest',
  // Pictures cost money per call (about ₹4 each, two per press), so each
  // admin gets this many presses an hour.
  aiPicturesPerHour: Number(process.env.AI_PICTURES_PER_HOUR ?? '20'),
  // E2E only: "Write with AI" answers with a fixed sentence (FAKE_AI_TEXT),
  // every picture is the same small PNG, and OpenAI is never called.
  aiFake: readTestFake('AI_FAKE', 'replaces OpenAI with a fixed test sentence and picture'),

  // ─── Geocoding ─────────────────────────────────────────────────────────────
  // Which adapter in lib/geo backs address search. Ola Maps has the best data
  // for Indian addresses; the adapter exists so this is a config change rather
  // than a rewrite when that stops being true.
  geoProvider: (process.env.GEO_PROVIDER ?? 'ola') as GeoProviderName,
  olaMapsApiKey: process.env.OLA_MAPS_API_KEY,
  /**
   * Domain this key is registered against in the Ola console.
   *
   * Ola authorises API keys against a domain allowlist and reads the ORIGIN
   * header to decide — Referer is ignored. Server-side calls send no Origin, so
   * a restricted key rejects every request with 403
   * `{"message":"Domain  is not allowed."}`.
   *
   * Leave unset if the key has no domain restriction, which is the better setup
   * for a server-side key: the allowlist is a browser protection, this key never
   * reaches a browser, and an Origin header is trivially forged by any caller.
   */
  olaMapsOrigin: process.env.OLA_MAPS_ORIGIN,
  // Provider responses are cached in Postgres (geo_cache) to stay inside the
  // free tier. Addresses do not move, so this can be generous — the ceiling is
  // how long a genuinely new building should take to appear, not correctness.
  geoCacheTtlHours: Number(process.env.GEO_CACHE_TTL_HOURS ?? '720'),
  // Autocomplete is the only endpoint whose call volume tracks typing rather
  // than saves, so it gets its own tighter per-user limit on top of the global
  // rate limiter.
  geoAutocompleteRateLimit: Number(
    process.env.GEO_AUTOCOMPLETE_RATE_LIMIT ?? '60'
  ),

  // ─── Zone finder (0064, Coverage & leads) ──────────────────────────────────
  // Google Places API (New) for "Find businesses in a zone". Unset means
  // Google is skipped and the panel says "Google not connected"; Ola (the
  // key above) still searches. Server only; the key needs a monthly cap set
  // in Google Cloud (docs: reference GOOGLE-PLACES-KEY-STEPS.md).
  googlePlacesApiKey: process.env.GOOGLE_PLACES_API_KEY?.trim() || undefined,
  // Searches per signed-in admin per hour. Each one is up to five Google
  // requests (one per kind ticked), the paid part.
  placesSearchRateLimit: Number(process.env.PLACES_SEARCH_RATE_LIMIT ?? '30'),
  // Service template writes (0082: add, edit, on/off, delete) per signed-in
  // admin per hour.
  serviceTemplateWriteRateLimit: Number(process.env.SERVICE_TEMPLATE_WRITE_RATE_LIMIT ?? '120'),
  // E2E only: the finder answers from a fixed list (lib/places/fake.ts) and
  // neither Google nor Ola is called.
  placesFake: readTestFake('PLACES_FAKE', 'replaces Google and Ola place searches with a fixed list'),
  /**
   * Whether an admin may show a garage to customers ("Show to customers",
   * `is_verified`) while it has no pin.
   *
   * The end state is `true`: a garage with no coordinates cannot be found by a
   * customer browsing nearby, cannot be distance-sorted, and cannot have its
   * doorstep coverage checked, so letting it go live is letting it fail quietly.
   *
   * It defaults to `false` because that is not where the data is yet. Most
   * garages predate the map picker and were nulled by 0019, and a hard gate
   * would mean nothing new can be verified until every one of them is
   * revisited. Flip it on once the backlog is pinned — the admin list already
   * shows which garages those are.
   */
  geoRequirePin: process.env.GEO_REQUIRE_PIN === 'true',

  /**
   * Whether offers on Home may be shown to a chosen audience (customers who
   * booked a garage, live near it, have a wash due, own a car type, or have
   * never booked) rather than to everyone.
   *
   * Off unless set to `on`. Choosing who sees an offer from booking history or
   * location is a new use of personal data, and the privacy policy says
   * location is only for finding garages and nothing is used for marketing.
   * So while this is off, only 'everyone' offers reach Home, booking history
   * and location are never read for offers, and the admin API refuses to save
   * any other audience (409 TARGETING_DISABLED). Turn it on in the same
   * release that updates the privacy policy. The E2E stack runs with it on.
   *
   * It only decides who sees an offer on Home. Anyone may still type the
   * code at checkout.
   */
  homeOfferTargeting: ['on', 'true', '1'].includes(
    (process.env.HOME_OFFER_TARGETING ?? '').trim().toLowerCase()
  ),

  /**
   * Whether the admin "Start pilot clean" tool exists: ADMIN_DATA_RESET=on.
   *
   * Off unless set to `on`, and while off every /admin/data-reset route is a
   * 404 and the admin nav hides the page. It deletes test bookings, refunds
   * and checkouts for good, so it is switched on in Production only for the
   * reset itself (after a backup) and removed again straight after; see
   * docs/test-data-reset.md. The "Test" mark on a booking works either way.
   */
  adminDataReset: isDataResetEnabled(process.env.ADMIN_DATA_RESET),

  /**
   * Whether refunds go back through Razorpay with nobody pressing anything:
   * AUTO_REFUNDS=on. Off unless set to exactly `on`, and while off the only
   * change from manual refunds is the admin Refund now button.
   *
   * When on, the clear-cut cases (garage declined or no-show, the customer
   * cancelled in time, Detlio cancelled, a checkout paid with no booking)
   * are refunded right after the cancel commits, and the pending-digest cron
   * retries anything missed or failed. Final-bill money, part refunds and
   * bookings with an open complaint always wait for a person. See
   * lib/refund-sending.ts. Refunds come out of the Razorpay balance, which
   * must cover them.
   */
  autoRefunds: (process.env.AUTO_REFUNDS ?? '').trim().toLowerCase() === 'on',
  // The most the automatic mode refunds in an IST day, in rupees. Once a
  // refund would take it past this, automatic refunds stop until the next
  // day and the team gets one Telegram alert; the button still works.
  autoRefundDailyCapInr: parseDailyCap(process.env.AUTO_REFUND_DAILY_CAP_INR),

  // ─── Gift a wash (lib/gift-credit.ts, 0049) ─────────────────────────────────
  /**
   * Whether customers can buy Detlio gifts, redeem them as Detlio credit and
   * pay for bookings with that credit: GIFTS_ENABLED=on. Off unless set to
   * exactly `on`, and while off every gift and credit route but the two
   * `/config` ones is a 404 before auth runs, the apps hide every entry
   * point, and checkout never reads or spends credit.
   *
   * Off by default for a legal reason, not a technical one: a prepaid
   * instrument redeemable at many merchants may be a semi-closed PPI that
   * needs RBI authorisation, and Detlio sells garages' services as a
   * marketplace. The owner's lawyer/CA must confirm the structure first
   * (apps/users/lib/legal/gifts.ts, not public copy). Credit already on
   * accounts stays on them while off, and bookings already paid with it
   * still get it back when they are cancelled (the cron does that either
   * way).
   */
  giftsEnabled: (process.env.GIFTS_ENABLED ?? '').trim().toLowerCase() === 'on',

  // ─── Off-app payment flags (lib/off-app-flags.ts, 0077) ─────────────────────
  /**
   * Whether Detlio's own daily checks add "Flagged by Detlio" entries to
   * admin's Bypass reports (a phone number, UPI ID or "pay directly" in a
   * garage's note; regular customers going quiet; repeated cancellations
   * after inspection): OFF_APP_FLAGS_ENABLED=on. Off unless set to exactly
   * `on`, and while off the checks never run, the admin list and its counts
   * leave flags out, and the screen is as before (docs/off-app-flags.md).
   */
  offAppFlagsEnabled: (process.env.OFF_APP_FLAGS_ENABLED ?? '').trim().toLowerCase() === 'on',

  // ─── Detlio Guarantee (lib/guarantee.ts, 0051) ──────────────────────────────
  /**
   * Whether customers can ask for a free redo within 48 hours of a job:
   * GUARANTEE_ENABLED=on. Off unless set to exactly `on`. While off every
   * guarantee route but the two `/config` ones is a 404 before auth runs,
   * the apps hide every entry point (the button, the checkout badge, the
   * portal's and admin's pages), and the cron's sweep reads nothing. Claims
   * already open stay as they are until it is on again; a refund Detlio
   * already approved stays owed (lib/refunds.ts reads the booking, not the
   * switch).
   */
  guaranteeEnabled: (process.env.GUARANTEE_ENABLED ?? '').trim().toLowerCase() === 'on',

  // ─── Shine Score (lib/shine-score.ts, 0078) ────────────────────────────────
  /**
   * The free AI cleanliness score from four photos, and the before/after
   * score on finished bookings: SHINE_SCORE_ENABLED=on. Off unless set to
   * exactly `on`. While off every Shine route but the public `/shine/config`
   * is a 404 before auth runs, the apps show nothing (Home's tile, the
   * booking card, admin's Shine checks tab), and finished jobs are not
   * scored. Needs OPENAI_API_KEY (or AI_FAKE in E2E); without one a scan
   * says "try again later" and uses up nothing.
   */
  shineScoreEnabled: (process.env.SHINE_SCORE_ENABLED ?? '').trim().toLowerCase() === 'on',

  // ─── Garage Book (modules/garage-book, 0072) ───────────────────────────────
  /**
   * The garage's own book (walk-ins, its own customers, reminders, money
   * owed, stats): GARAGE_BOOK=on. Off unless set to exactly `on`. While off
   * every /vendors/me/book and /admin/vendors/:id/book route is a 404 before
   * auth runs, GET /vendors/me says `garageBook.enabled: false`, and the
   * garage apps show exactly today's tabs and screens.
   */
  garageBook: (process.env.GARAGE_BOOK ?? '').trim().toLowerCase() === 'on',
  /**
   * Enquiries (modules/enquiries, 0088): one inbox in Garage Book for the
   * people who asked but haven't booked (calls, walk-ins, Excel lists; part
   * B adds Instagram and WhatsApp). ENQUIRIES=on, and Garage Book must be on
   * too. While off every /vendors/me/book/enquiries route is a 404 before
   * auth, the follow-up sweep reads nothing, and GET /vendors/me and
   * /app-config say `enquiries` is off, so the apps show nothing of it.
   */
  enquiries: (process.env.ENQUIRIES ?? '').trim().toLowerCase() === 'on',
  /**
   * The customer site Garage Book's public pages live on (0074): a bill at
   * `<site>/b/<token>`, a garage's booking page at `<site>/g/<slug>`, and a
   * garage's Detlio page at `<site>/garage/<id>`. GARAGE_BOOK_SITE_URL,
   * default https://detlio.com. Sent in WhatsApps and printed on QR posters,
   * so it must be an address that will still work in a year.
   */
  garageBookSiteUrl: (process.env.GARAGE_BOOK_SITE_URL?.trim() || 'https://detlio.com').replace(/\/+$/, ''),

  // ─── Online payment fee for a garage's own customers (lib/own-link.ts, 0087)
  /**
   * The secret a garage's Detlio pay links are signed with: OWN_LINK_SECRET,
   * at least 32 characters. Unset (or shorter) means no link can be made and
   * every `?own=` token is ignored (the booking takes normal commission).
   * Changing it ends every link already sent (each lives 14 days).
   */
  ownLinkSecret: readOwnLinkSecret(process.env.OWN_LINK_SECRET),
  /**
   * The online payment fee on a pay-link booking for a garage with no rate
   * of its own: OWN_LINK_FEE_DEFAULT_BPS, basis points 0–1000 (300 = 3%),
   * default 300. Read at checkout; a booking keeps the rate it was made at.
   */
  ownLinkFeeDefaultBps: parseOwnLinkDefaultBps(process.env.OWN_LINK_FEE_DEFAULT_BPS),

  // ─── Enquiries part B: Instagram and WhatsApp (modules/enquiry-channels, 0089)
  // Two Meta apps (META-FACTS-DEC-2026.md): an Instagram app with "API setup
  // with Unified Login", and a WhatsApp app (Tech Provider, Embedded Signup
  // v5). Each channel is off (connect routes 503 ENQUIRY_IG_OFF / _WA_OFF, webhooks
  // refused) until its app id, secret and configuration id are set, plus
  // META_TOKEN_KEY to keep the garages' tokens encrypted. The webhook and
  // callback routes work whenever the variables are set, whatever any
  // garage's switch says, so Meta can check them before a garage is on.
  /** The Graph API version both apps call (v27.0, 6 Dec 2026). The Conversions API keeps its own pin (lib/meta-capi.ts). */
  metaGraphVersion: readGraphVersion(process.env.META_GRAPH_VERSION),
  /** The Instagram app (Unified Login): its id is public, the secret signs its webhooks. */
  igMetaAppId: process.env.IG_META_APP_ID?.trim() || undefined,
  igMetaAppSecret: process.env.IG_META_APP_SECRET?.trim() || undefined,
  /** The Unified Login configuration (its permissions and token expiry). Not secret. */
  igLoginConfigId: process.env.IG_LOGIN_CONFIG_ID?.trim() || undefined,
  /** Exactly the redirect URI set on the app: <API>/api/v1/meta/instagram/callback. */
  igRedirectUri: process.env.IG_REDIRECT_URI?.trim() || undefined,
  /** The WhatsApp app (Tech Provider): its id is public, the secret signs its webhooks. */
  waMetaAppId: process.env.WA_META_APP_ID?.trim() || undefined,
  waMetaAppSecret: process.env.WA_META_APP_SECRET?.trim() || undefined,
  /** The Embedded Signup configuration id. Not secret. */
  waEsConfigId: process.env.WA_ES_CONFIG_ID?.trim() || undefined,
  /** What Meta's webhook handshake must send (hub.verify_token), the same for both apps. */
  metaWebhookVerifyToken: process.env.META_WEBHOOK_VERIFY_TOKEN?.trim() || undefined,
  /**
   * The key the garages' Meta tokens are encrypted with (AES-256-GCM):
   * META_TOKEN_KEY, 32 random bytes in base64 (`openssl rand -base64 32`).
   * META_TOKEN_KEY_PREVIOUS, while rotating: the old key, still read. A key
   * that isn't 32 bytes counts as unset (both channels off).
   */
  metaTokenKeys: readTokenKeys(process.env.META_TOKEN_KEY, process.env.META_TOKEN_KEY_PREVIOUS),
  /**
   * E2E only: Graph calls go to this API's own fake (/api/v1/fake-meta), Meta's
   * login dialog included, and nothing reaches Meta. Refused in production.
   */
  metaFake: readTestFake('META_FAKE', 'sends Instagram and WhatsApp calls to a fake Graph API instead of Meta'),
  /** Where the fake is reached (this API's own address). E2E only. */
  metaFakeBaseUrl: (process.env.META_FAKE_BASE_URL ?? 'http://localhost:8080').replace(/\/+$/, ''),
  /** The garage web app: the Instagram callback sends the garage back there, and the WhatsApp connect page lives there. */
  vendorSiteUrl: (process.env.VENDOR_SITE_URL?.trim() || 'https://vendor.detlio.com').replace(/\/+$/, ''),
  /** "Draft a reply" presses per garage login per hour (a whole number; else 120). */
  enquiryAiRateLimit: readPositiveInt('ENQUIRY_AI_RATE_LIMIT', 120),
  /**
   * The AI's reads of new Instagram/WhatsApp messages per garage per hour
   * (ENQUIRY_AI_READS_PER_HOUR, default 60); past it, messages arrive unread.
   */
  enquiryAiReadsPerHour: readPositiveInt('ENQUIRY_AI_READS_PER_HOUR', 60),
  /**
   * Garage Book's public pages (a bill, a booking page), per IP per minute:
   * GARAGE_BOOK_PUBLIC_RATE_LIMIT, default 60. Read on each request.
   */
  garageBookPublicRateLimit: Number(process.env.GARAGE_BOOK_PUBLIC_RATE_LIMIT ?? '60'),
  /**
   * Booking on a garage's own link (no sign-in, no OTP), per IP per hour:
   * GARAGE_LINK_BOOK_RATE_LIMIT, default 10. Each phone is also held to a
   * few bookings a day at one garage, counted in the database.
   */
  garageLinkBookRateLimit: Number(process.env.GARAGE_LINK_BOOK_RATE_LIMIT ?? '10'),

  // ─── Detlio Rewards (lib/rewards.ts, 0050) ─────────────────────────────────
  /**
   * The master switch for the loyalty programme (Shine Card stamps, scratch
   * cards, streaks, levels, Invite a friend): REWARDS_ENABLED=on. Off unless
   * set. The admin's own switch (Rewards → Settings) works only while this
   * is on. While either is off every rewards route but the /config ones is
   * a 404 before auth, the apps hide every entry point, completed bookings
   * earn nothing, the cron sends no nudge, and a reward voucher is refused
   * at checkout. Every number (the monthly budget included) is a setting
   * the team edits in admin, stored in reward_settings.
   */
  rewardsEnabled: (process.env.REWARDS_ENABLED ?? '').trim().toLowerCase() === 'on',

  // ─── Printed coupons (lib/coupons.ts, 0056) ────────────────────────────────
  /**
   * The secret printed coupon codes are derived from and hashed with:
   * COUPON_SECRET, or JWT_SECRET while that is unset. Codes are never
   * stored, so **changing it while coupons are out ends every printed code**
   * (and a batch made under the old one can't be printed again). Set it once,
   * before the first batch goes to print, and never rotate it with
   * JWT_SECRET.
   */
  couponSecret: process.env.COUPON_SECRET?.trim() || null,
  /**
   * The customer site a coupon's QR opens (`<site>/c/<code>`):
   * COUPON_SITE_URL, default https://detlio.com. Printed on paper, so it
   * must be the address that will still work in a year.
   */
  couponSiteUrl: (process.env.COUPON_SITE_URL?.trim() || 'https://detlio.com').replace(/\/+$/, ''),

  // ─── Garage response deadline (lib/response-deadline.ts, 0042) ─────────────
  /**
   * How many opening-hours minutes a garage has to accept (or reject, or
   * suggest other times for) a paid booking: GARAGE_RESPONSE_MINUTES, a whole
   * number from 5 to 240, default 30. Never later than an hour before the
   * slot, with a 15-minute floor from payment; see lib/response-deadline.ts.
   */
  garageResponseMinutes: parseResponseMinutes(process.env.GARAGE_RESPONSE_MINUTES),
  /**
   * Whether a paid booking nobody accepted in time is cancelled and refunded:
   * AUTO_CANCEL_UNANSWERED=on. Off unless set to exactly `on`, so the team can
   * tell garages first. While off the deadline is still worked out, stored
   * and shown to the garage and the customer as guidance, Accept and Suggest
   * times are never refused for it (no 409 RESPONSE_TIME_PASSED), and the
   * pending-digest cron cancels nothing.
   */
  autoCancelUnanswered: isAutoCancelOn(process.env.AUTO_CANCEL_UNANSWERED),

  // ─── Job photo standards (lib/job-photo-standards.ts, 0045) ────────────────
  /**
   * Whether garages must add 2 before photos to start a job and 2 after
   * photos to finish it: JOB_PHOTOS_REQUIRED, **off unless set to `on`**
   * (pilot: garages are nudged, not blocked; JOB_PHOTOS_REQUIRED_GARAGES turns
   * it on garage by garage). Admin can still waive it on one booking.
   */
  jobPhotosRequired: parsePhotosRequired(process.env.JOB_PHOTOS_REQUIRED),
  /**
   * Garage ids (comma separated) that have the standard while
   * JOB_PHOTOS_REQUIRED is off: the garage-by-garage roll-out, and how the E2E
   * suite turns it on for its own garage only. Ignored while it is on.
   */
  jobPhotosRequiredGarages: parseRequiredGarages(process.env.JOB_PHOTOS_REQUIRED_GARAGES),

  // ─── Car condition check at handover (lib/condition-check.ts, 0075) ────────
  /**
   * The guided 8-angle walk-round, Detlio's AI marks on it, the customer's
   * "Looks right" and the after-job comparison: CONDITION_CHECK_ENABLED,
   * **off unless set to `on`**. Off = the job photos exactly as before (the
   * 5-slot checklist, no marks, nothing new on either app).
   */
  conditionCheckEnabled: parseConditionCheckEnabled(process.env.CONDITION_CHECK_ENABLED),
  /**
   * Garage ids (comma separated) that have the check while
   * CONDITION_CHECK_ENABLED is off: a garage-by-garage roll-out, and how the
   * E2E suite turns it on for its own garage only. Ignored while it is on.
   */
  conditionCheckGarages: parseRequiredGarages(process.env.CONDITION_CHECK_GARAGES),
  /**
   * Detlio's look at a car-check photo, per signed-in garage person per hour.
   * Each is a paid OpenAI request; a job has at most 16 (8 before, 8 after),
   * plus a retake now and then.
   */
  conditionCheckReadRateLimit: Number(process.env.CONDITION_CHECK_READ_RATE_LIMIT ?? '120'),

  // ─── Rate limiting ─────────────────────────────────────────────────────────
  // Both limiters key on client IP. The defaults are the production values;
  // they are configurable because a test suite runs every request from a single
  // IP and would otherwise spend most of a run being throttled by itself.
  authRateLimit: Number(process.env.AUTH_RATE_LIMIT ?? '10'),
  globalRateLimit: Number(process.env.GLOBAL_RATE_LIMIT ?? '100'),
  // Usage-event batches (POST /events) per IP per minute. Counted on their
  // own and never against the global limit above, so analytics can never
  // use up a customer's allowance for checkout. The app sends a batch every
  // few seconds at most, and only while something happened.
  analyticsRateLimit: Number(process.env.ANALYTICS_RATE_LIMIT ?? '60'),
  // Gift code lookups and redemptions (POST /gifts/lookup, /users/me/gifts/
  // redeem) per IP per minute. Wrong codes are also counted in the database
  // (lib/gift-credit.ts), which is the real cap on guessing.
  giftCodeRateLimit: Number(process.env.GIFT_CODE_RATE_LIMIT ?? '20'),
  // Service History certificate lookups (POST /certificates/verify, 0053) per
  // IP per minute. Tokens are 192 bits, so this caps load rather than
  // guessing. The customer app's /verify page calls it from its server, so
  // that page also limits each viewer itself (apps/users/lib/certificates.ts).
  certificateLookupRateLimit: Number(process.env.CERTIFICATE_LOOKUP_RATE_LIMIT ?? '60'),
  // Coupon code lookups and redemptions (POST /coupons/lookup,
  // /users/me/coupons/redeem, 0056) per IP per minute. Wrong codes are also
  // counted in the database (lib/coupons.ts), which is the real cap on
  // guessing.
  couponCodeRateLimit: Number(process.env.COUPON_CODE_RATE_LIMIT ?? '20'),

  // Customer reach, part 2 (0062): sending a request, joining an area's list
  // and recommending a garage, per signed-in customer per hour, on their own
  // count. The database caps them too (two open requests, one sign-up per
  // zone); this stops bursts.
  reachWriteRateLimit: Number(process.env.REACH_WRITE_RATE_LIMIT ?? '20'),

  // ─── Repair & bodywork quotes (lib/repair-quotes.ts, 0076) ─────────────────
  /**
   * Whether customers can ask nearby garages for repair & bodywork quotes:
   * REPAIR_QUOTES_ENABLED=on. Off unless set to exactly `on`. While off every
   * repair-quote route but the public `/repair-quotes/config` is a 404 (the
   * customer's, the garage's and admin's), the customer's Home has no tile,
   * the garage's Requests page shows only visit requests, and admin's
   * "Takes repair & bodywork quotes" switch and Repair quotes tab are hidden.
   * The switch a garage already has stays as it is.
   */
  repairQuotesEnabled: (process.env.REPAIR_QUOTES_ENABLED ?? '').trim().toLowerCase() === 'on',
  /**
   * Briefs written by the AI from a customer's pictures, per signed-in
   * customer per hour: REPAIR_QUOTE_AI_RATE_LIMIT, default 20. Read on each
   * request.
   */
  repairQuoteAiRateLimit: Number(process.env.REPAIR_QUOTE_AI_RATE_LIMIT ?? '20'),

  // ─── Usage events (lib/analytics.ts) ───────────────────────────────────────
  // E2E only: let Playwright's headless browser record events, which are
  // otherwise dropped with crawlers. Refused in production.
  analyticsAllowHeadless: readTestFake(
    'ANALYTICS_ALLOW_HEADLESS',
    'records usage events from headless browsers'
  ),
} as const

/**
 * Whether garages can connect Instagram (0089): the Instagram app's id,
 * secret, Unified Login configuration and redirect URI, and META_TOKEN_KEY.
 * Its webhooks are refused while it is off.
 */
export function isInstagramConfigured(): boolean {
  return Boolean(
    env.igMetaAppId && env.igMetaAppSecret && env.igLoginConfigId && env.igRedirectUri && env.metaTokenKeys.length > 0
  )
}

/**
 * Whether garages can connect WhatsApp (0089): the WhatsApp app's id, secret
 * and Embedded Signup configuration, and META_TOKEN_KEY.
 */
export function isWhatsAppConfigured(): boolean {
  return Boolean(env.waMetaAppId && env.waMetaAppSecret && env.waEsConfigId && env.metaTokenKeys.length > 0)
}

/** Whether notifications to the native apps are on (the Expo access token is set). */
export function isDevicePushEnabled(): boolean {
  return env.expoPushAccessToken !== undefined
}

/** Whether any notification channel is on: browsers, phones, or both. */
export function isAnyPushEnabled(): boolean {
  return isPushEnabled() || isDevicePushEnabled()
}

/** Whether browser notifications are on (VAPID set, or the E2E stand-in). */
export function isPushEnabled(): boolean {
  return isPushConfigured({
    publicKey: env.vapidPublicKey,
    privateKey: env.vapidPrivateKey,
    subject: env.vapidSubject,
    fake: env.pushFake,
  })
}
