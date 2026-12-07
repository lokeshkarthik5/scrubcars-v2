import type { Context } from 'hono'
import { createMiddleware } from 'hono/factory'
import { env } from '../lib/env.js'
import { AppError } from '../lib/errors.js'

interface RateLimitEntry {
  count: number
  resetAt: number
}

/** Who a request counts against: the client's IP unless a limiter says otherwise. */
type RateLimitKey = (c: Context) => string

/** The client's address as the limiters count it (gift codes count wrong tries by it too). */
export const byClientIp: RateLimitKey = (c) =>
  c.req.header('x-forwarded-for')?.split(',')[0].trim() ??
  c.req.header('x-real-ip') ??
  'unknown'

/**
 * `limit` may be a function, read on each request, for a limit a test sets
 * after the module has loaded.
 */
function createRateLimiter(
  limitOf: number | (() => number),
  windowMs: number,
  keyOf: RateLimitKey = byClientIp
) {
  const store = new Map<string, RateLimitEntry>()

  return createMiddleware(async (c, next) => {
    const key = keyOf(c)
    const limit = typeof limitOf === 'function' ? limitOf() : limitOf

    const now = Date.now()
    const entry = store.get(key)

    if (!entry || now >= entry.resetAt) {
      store.set(key, { count: 1, resetAt: now + windowMs })
      return next()
    }

    if (entry.count >= limit) {
      const retryAfter = Math.ceil((entry.resetAt - now) / 1000)
      // Carried on the error rather than set here: app.onError builds the
      // response, and it writes the Retry-After header from this.
      throw new AppError(429, 'Too many requests', 'RATE_LIMIT_EXCEEDED', {
        retryAfterSeconds: retryAfter,
      })
    }

    entry.count++
    return next()
  })
}

// Sensitive auth actions. 10 per minute in production; see env.authRateLimit
// for why it is configurable.
export const rateLimiter = createRateLimiter(env.authRateLimit, 60 * 1000)

// Global API guard. 100 per minute in production.
export const globalRateLimiter = createRateLimiter(env.globalRateLimit, 60 * 1000)

// Address autocomplete is the only endpoint whose call volume tracks typing
// rather than saves, so it is the only one that can burn the map provider's
// free tier through ordinary use. The client debounces; this is the backstop
// for a client that stops debouncing.
export const geoAutocompleteRateLimiter = createRateLimiter(
  env.geoAutocompleteRateLimit,
  60 * 1000
)

// The customer app's usage events (POST /events). Per IP here; the service
// also caps each visit (modules/analytics). The route is left out of the
// global limiter (app.ts), so this is its only limit and analytics never
// spends the allowance a customer needs for checkout.
export const analyticsRateLimiter = createRateLimiter(env.analyticsRateLimit, 60 * 1000)

// "Write with AI" in the admin editor. Each call is a paid OpenAI request, so
// it is counted per signed-in admin rather than per IP, and per hour: a
// "Fill all empty descriptions" on a big garage is a burst of calls, which a
// per-minute limit would cut short for no saving. Mounted after
// authMiddleware, which is what puts `auth` on the context; the IP is only a
// fallback for a route that forgot to.
const bySignedInAdmin: RateLimitKey = (c) => {
  const auth = c.get('auth') as { sub?: string } | undefined
  return auth?.sub ? `admin:${auth.sub}` : byClientIp(c)
}

export const aiDescribeRateLimiter = createRateLimiter(
  env.aiDescribeRateLimit,
  60 * 60 * 1000,
  bySignedInAdmin
)

// Detlio's look at a car condition check photo (0075), per signed-in garage
// person per hour: each is a paid vision request. Keyed like the admin AI
// limits, on the session's person.
export const conditionReadRateLimiter = createRateLimiter(
  () => env.conditionCheckReadRateLimit,
  60 * 60 * 1000,
  bySignedInAdmin
)

// Reading a garage's documents on Add garage, per signed-in admin per hour,
// for the same reasons: each photo read is a paid request, and the dearest.
export const aiImportRateLimiter = createRateLimiter(
  env.aiImportRateLimit,
  60 * 60 * 1000,
  bySignedInAdmin
)

// "Send test alert" (admin → Alerts), per signed-in admin per hour: each one
// posts to the real team chat.
export const telegramTestRateLimiter = createRateLimiter(
  env.telegramTestRateLimit,
  60 * 60 * 1000,
  bySignedInAdmin
)

// Back up all garages (owner only), per signed-in admin per hour: the
// manifest, the start and every page of every sheet count. BACKUP_RATE_LIMIT,
// default 2000; read on each request, so a test can lower it.
export const backupRateLimiter = createRateLimiter(
  () => env.backupRateLimit,
  60 * 60 * 1000,
  bySignedInAdmin
)

// Gift codes (0049): looking one up or redeeming it, per IP per minute, on
// its own count (never the login limiter's). A burst backstop in front of
// the wrong-code limit the gifts service keeps in the database, which is
// what actually caps guessing across instances.
export const giftCodeRateLimiter = createRateLimiter(env.giftCodeRateLimit, 60 * 1000)

// Printed coupon codes (0056): the /c page's lookup and redeeming, per IP
// per minute, on their own count. Wrong codes are counted per hour in the
// database too (coupon_code_attempts); this caps bursts.
export const couponCodeRateLimiter = createRateLimiter(env.couponCodeRateLimit, 60 * 1000)

// Service History certificate lookups (0053): the public /verify page's one
// call, per IP per minute, on its own count. Unknown and revoked tokens are
// the same 404, and a token is 192 bits, so this is a load cap, not the
// thing that stops guessing.
export const certificateLookupRateLimiter = createRateLimiter(
  env.certificateLookupRateLimit,
  60 * 1000
)

// "Find businesses in a zone" (0064), per signed-in admin per hour: each
// search is up to five Google requests, the paid part. Read on each request
// (PLACES_SEARCH_RATE_LIMIT), so the routes test can lower it.
export const placesSearchRateLimiter = createRateLimiter(
  () => env.placesSearchRateLimit,
  60 * 60 * 1000,
  bySignedInAdmin
)

// Customer reach, part 2 (0062): requests, area sign-ups and recommendations,
// per signed-in customer per hour (the IP only for a route that forgot
// authMiddleware). REACH_WRITE_RATE_LIMIT, default 20.
const bySignedInCustomer: RateLimitKey = (c) => {
  const auth = c.get('auth') as { sub?: string } | undefined
  return auth?.sub ? `customer:${auth.sub}` : byClientIp(c)
}

export const reachWriteRateLimiter = createRateLimiter(env.reachWriteRateLimit, 60 * 60 * 1000, bySignedInCustomer)

// Repair quotes (0076): the AI brief from a customer's pictures, per signed-in
// customer per hour. REPAIR_QUOTE_AI_RATE_LIMIT, default 20.
export const repairQuoteAiRateLimiter = createRateLimiter(
  () => env.repairQuoteAiRateLimit,
  60 * 60 * 1000,
  bySignedInCustomer
)

// Garage Book's public pages (0074): a bill (/b/<token>) and a garage's
// booking page (/g/<slug>), per IP per minute. A bill token is 144 bits, so
// this is a load cap, not what stops guessing.
export const garageBookPublicRateLimiter = createRateLimiter(() => env.garageBookPublicRateLimit, 60 * 1000)

// Booking on a garage's own link: no sign-in and no OTP, so per IP per hour
// here, and per phone per garage per day in the database (garage-book-link).
export const garageLinkBookRateLimiter = createRateLimiter(() => env.garageLinkBookRateLimit, 60 * 60 * 1000)

// Service templates (0082): Add, Edit, On/Off and Delete, per signed-in admin
// per hour. Nothing paid, but each is a write every garage's editor reads;
// this caps a script or a stuck button. SERVICE_TEMPLATE_WRITE_RATE_LIMIT,
// default 120, read on each request so the routes test can lower it.
export const serviceTemplateWriteRateLimiter = createRateLimiter(
  () => env.serviceTemplateWriteRateLimit,
  60 * 60 * 1000,
  bySignedInAdmin
)

// Enquiries' AI draft (0089), per signed-in garage person per hour: each is
// a paid OpenAI request. ENQUIRY_AI_RATE_LIMIT, default 120; read on each
// request, so a test can lower it.
export const enquiryAiRateLimiter = createRateLimiter(
  () => env.enquiryAiRateLimit,
  60 * 60 * 1000,
  bySignedInAdmin
)
