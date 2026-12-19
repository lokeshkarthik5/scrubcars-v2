import type { GarageReadiness, GarageReadinessItem, GarageReadinessKey } from './api/readiness'
import { msg } from './i18n/translate'

/**
 * The garage's setup checklist in its own words (P-08), with the garage
 * app's screen that puts each item right (apps/vendors-app routes: the
 * Settings sections are `?section=` of app/(tabs)/settings/index.tsx,
 * lib/settings-logic.ts SETTINGS_SECTIONS). English here, marked with msg():
 * show it as t(row.label).
 *
 * `route` null: nothing in the app changes it (car types are set by Detlio
 * after onboarding), so the row says who to ask instead of opening a screen.
 */
export interface GarageReadinessWords {
  label: string
  route: string | null
}

export const GARAGE_READINESS_WORDS: Record<GarageReadinessKey, GarageReadinessWords> = {
  services: { label: msg('Add your services'), route: '/services' },
  booking_type: { label: msg('Choose how customers book: at your garage or doorstep'), route: '/settings?section=job-types' },
  address: { label: msg('Add your garage address and pincode'), route: '/settings?section=location' },
  hours: { label: msg('Set your opening hours'), route: '/settings?section=hours' },
  pin: { label: msg('Pin your garage on the map'), route: '/settings?section=location' },
  descriptions: { label: msg('Describe your services'), route: '/services' },
  bays: { label: msg('Say how many cars you can take at once'), route: '/settings?section=capacity' },
  pickup_terms: { label: msg('Accept the pickup & drop terms'), route: '/settings?section=pickup' },
  photos: { label: msg('Add photos of your garage'), route: '/photos' },
  logo: { label: msg('Add your logo'), route: '/photos' },
  car_types: { label: msg('Ask Detlio to set the car sizes you take'), route: null },
  doorstep_radius: { label: msg('Set how far you travel for doorstep jobs'), route: '/settings?section=location' },
  pickup_radius: { label: msg('Set how far you pick up cars'), route: '/settings?section=pickup' },
  durations: { label: msg('Add how long each service takes'), route: '/services' },
  documents: { label: msg('Upload your documents'), route: '/settings/documents' },
}

export interface GarageReadinessRow extends GarageReadinessItem, GarageReadinessWords {}

/** One item with its words and screen, or null for a key this app doesn't know yet. */
export function garageReadinessRow(item: GarageReadinessItem): GarageReadinessRow | null {
  const words = (GARAGE_READINESS_WORDS as Record<string, GarageReadinessWords | undefined>)[item.key]
  return words ? { ...item, ...words } : null
}

/** The rows to show, known keys only, in the server's order (blocking, fix, optional). */
export function garageReadinessRows(readiness: GarageReadiness): GarageReadinessRow[] {
  return readiness.items.flatMap((item) => {
    const row = garageReadinessRow(item)
    return row ? [row] : []
  })
}

/** Everything counted is done: the checklist can step aside. */
export function garageReady(readiness: GarageReadiness): boolean {
  return readiness.doneCount >= readiness.totalCount
}

/**
 * The items a garage is nudged to finish, most important first (Partner
 * 1.0.1): the weekly push (apps/server/src/lib/profile-nudge.ts NUDGE_ORDER)
 * and the garage app's one to-do banner on Home ask for the first one not
 * done, in this order. What stops customers booking at all comes first
 * (services, how they book, the address, hours), then what they get wrong
 * without it (pin, descriptions, bays, pickup terms), then how the garage
 * looks (photos, logo). The server keeps its own copy, as it never imports
 * core at run time; profile-nudge.test.ts pins the two equal.
 */
export const GARAGE_NUDGE_ORDER = [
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
] as const satisfies readonly GarageReadinessKey[]

export type GarageNudgeKey = (typeof GARAGE_NUDGE_ORDER)[number]

/**
 * Each nudged item's one-line reason, under its checklist words: the push's
 * body (PROFILE_NUDGE_WORDS in profile-nudge.ts, pinned equal by its test)
 * and the Home banner's line. English, marked with msg(): show it as t(…).
 */
export const GARAGE_NUDGE_REASONS: Record<GarageNudgeKey, string> = {
  services: msg('Customers can only book what you list. It takes a minute.'),
  booking_type: msg('Customers can’t book you until you choose. It takes a minute.'),
  address: msg('Customers need to know where to bring their car. It takes a minute.'),
  hours: msg('Customers can only pick times when you’re open. It takes a minute.'),
  pin: msg('Customers nearby find you on the map. It takes a minute.'),
  descriptions: msg('Customers book more when they know what’s included. It takes a minute.'),
  bays: msg('So you never get more bookings than you can handle. It takes a minute.'),
  pickup_terms: msg('Customers can’t book pickup & drop until you do. It takes a minute.'),
  photos: msg('Customers like to see the bay before they book. It takes a minute.'),
  logo: msg('Your logo helps customers spot your garage. It takes a minute.'),
}

export interface GarageTodo {
  key: GarageNudgeKey
  /** The checklist's words: show as t(label). */
  label: string
  /** Why, in one line: show as t(reason). */
  reason: string
  /** The garage app screen that puts it right. */
  route: string
}

/**
 * The one item to ask for now: the first counted item not done, in
 * GARAGE_NUDGE_ORDER, leaving out any in `skip` (hidden for now, or already
 * asked for by another notice on the screen). Null when nothing is left.
 */
export function garageTodo(readiness: Pick<GarageReadiness, 'items'>, skip: ReadonlySet<string> = new Set()): GarageTodo | null {
  const missing = new Set(readiness.items.filter((item) => item.counted && !item.done).map((item) => item.key))
  const key = GARAGE_NUDGE_ORDER.find((k) => missing.has(k) && !skip.has(k))
  if (!key) return null
  const words = GARAGE_READINESS_WORDS[key]
  return { key, label: words.label, reason: GARAGE_NUDGE_REASONS[key], route: words.route ?? '/home' }
}

/**
 * The "Finish your garage" list: every counted item, the ones not done first
 * and in GARAGE_NUDGE_ORDER (the same order the banner and the push ask in),
 * then the done ones. Keys this app doesn't know are left out.
 */
export function garageSetupList(readiness: Pick<GarageReadiness, 'items'>): GarageReadinessRow[] {
  const rank = (key: string) => {
    const at = (GARAGE_NUDGE_ORDER as readonly string[]).indexOf(key)
    return at === -1 ? GARAGE_NUDGE_ORDER.length : at
  }
  return garageReadinessRows({ ...readiness, doneCount: 0, totalCount: 0 })
    .filter((row) => row.counted)
    .sort((a, b) => Number(a.done) - Number(b.done) || rank(a.key) - rank(b.key))
}
