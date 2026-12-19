/**
 * The weekly "finish your profile" push to a garage's owner (Partner 1.0.1,
 * 0092): the pure rules. Which one missing item to ask for, its words and
 * screen, the 7-day limit and the quiet hours. The run itself:
 * modules/vendors/profile-nudges.service.ts, called by POST /ops/profile-nudges
 * (an outside weekly timer).
 *
 * Asked for: the first missing item, in NUDGE_ORDER, among the garage's own
 * checklist items that count (lib/vendor-readiness.ts garageChecklist:
 * blocking and fix items the garage can put right, plus photos and logo).
 * Car types (only Detlio sets them) and the optional extras are never asked
 * for. Nothing missing: no push, and the garage drops out of the run.
 *
 * The titles are the garage app's checklist words
 * (packages/core/src/garage-readiness.ts GARAGE_READINESS_WORDS), and the
 * screens its routes, so the push and the Home banner say the same thing.
 * The garage app's Home banner picks its item in the same order with the
 * same reasons: core's GARAGE_NUDGE_ORDER and GARAGE_NUDGE_REASONS
 * (packages/core/src/garage-readiness.ts), a copy because the server never
 * imports core at run time. profile-nudge.test.ts pins them equal.
 */
import type { PushMessage } from './push.js'
import type { GarageChecklist, GarageChecklistKey } from './vendor-readiness.js'

export type NudgeKey = Extract<
  GarageChecklistKey,
  'services' | 'booking_type' | 'address' | 'hours' | 'pin' | 'descriptions' | 'bays' | 'pickup_terms' | 'photos' | 'logo'
>

/**
 * Most important first: what stops customers booking at all (services, how
 * they book, the address, hours), then what they get wrong without it (the
 * map pin, descriptions, bays, pickup terms), then how the garage looks
 * (photos, logo). The same order as the checklist (lib/vendor-readiness.ts
 * CHECKLIST).
 */
export const NUDGE_ORDER: readonly NudgeKey[] = [
  'services',
  'booking_type',
  'address',
  'hours',
  'pin',
  'descriptions',
  'bays',
  'pickup_terms',
  'photos',
  'logo',
]

/** Each item's push: the checklist's words, a one-line reason, and the screen that puts it right. */
export const PROFILE_NUDGE_WORDS: Record<NudgeKey, { title: string; body: string; url: string }> = {
  services: {
    title: 'Add your services',
    body: 'Customers can only book what you list. It takes a minute.',
    url: '/services',
  },
  booking_type: {
    title: 'Choose how customers book: at your garage or doorstep',
    body: 'Customers can’t book you until you choose. It takes a minute.',
    url: '/settings?section=job-types',
  },
  address: {
    title: 'Add your garage address and pincode',
    body: 'Customers need to know where to bring their car. It takes a minute.',
    url: '/settings?section=location',
  },
  hours: {
    title: 'Set your opening hours',
    body: 'Customers can only pick times when you’re open. It takes a minute.',
    url: '/settings?section=hours',
  },
  pin: {
    title: 'Pin your garage on the map',
    body: 'Customers nearby find you on the map. It takes a minute.',
    url: '/settings?section=location',
  },
  descriptions: {
    title: 'Describe your services',
    body: 'Customers book more when they know what’s included. It takes a minute.',
    url: '/services',
  },
  bays: {
    title: 'Say how many cars you can take at once',
    body: 'So you never get more bookings than you can handle. It takes a minute.',
    url: '/settings?section=capacity',
  },
  pickup_terms: {
    title: 'Accept the pickup & drop terms',
    body: 'Customers can’t book pickup & drop until you do. It takes a minute.',
    url: '/settings?section=pickup',
  },
  photos: {
    title: 'Add photos of your garage',
    body: 'Customers like to see the bay before they book. It takes a minute.',
    url: '/photos',
  },
  logo: {
    title: 'Add your logo',
    body: 'Your logo helps customers spot your garage. It takes a minute.',
    url: '/photos',
  },
}

/** At most one nudge per garage in this long, however often the route is called. */
export const NUDGE_EVERY_MS = 7 * 24 * 60 * 60 * 1000

/** The one item to ask for: the first missing in NUDGE_ORDER, or null when nothing is. */
export function pickNudge(checklist: Pick<GarageChecklist, 'items'>): NudgeKey | null {
  const missing = new Set(checklist.items.filter((item) => item.counted && !item.done).map((item) => item.key))
  return NUDGE_ORDER.find((key) => missing.has(key)) ?? null
}

/** Whether a garage last nudged at `sentAt` may be nudged again now. */
export function nudgeDue(sentAt: Date | string | null, now: Date): boolean {
  if (sentAt === null) return true
  return now.getTime() - new Date(sentAt).getTime() >= NUDGE_EVERY_MS
}

/** Sent before this is "within the last 7 days". */
export function nudgeCutoff(now: Date): Date {
  return new Date(now.getTime() - NUDGE_EVERY_MS)
}

/**
 * Quiet hours, the same as the team's pending digest (lib/pending-digest.ts):
 * nothing from 22:00 to 07:00 IST. A nudge is never urgent, so a run then
 * sends nothing and the next one catches up.
 */
export const NUDGE_QUIET_FROM_HOUR = 22
export const NUDGE_MORNING_HOUR = 7

export function isNudgeQuietHour(now: Date): boolean {
  // IST is UTC+5:30, no daylight saving.
  const hour = new Date(now.getTime() + 330 * 60_000).getUTCHours()
  return hour >= NUDGE_QUIET_FROM_HOUR || hour < NUDGE_MORNING_HOUR
}

/** The push for one item. A reminder, not booking news; one per garage on the device (its tag). */
export function profileNudgeMessage(key: NudgeKey): PushMessage {
  const words = PROFILE_NUDGE_WORDS[key]
  return {
    title: words.title,
    body: words.body,
    url: words.url,
    tag: 'profile-nudge',
    category: 'reminder',
    // A day: still useful tomorrow, never a pile of old ones.
    ttlSeconds: 24 * 60 * 60,
    urgency: 'normal',
  }
}
