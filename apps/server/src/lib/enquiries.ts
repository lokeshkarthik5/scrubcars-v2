/**
 * Enquiries' rules (0088, modules/enquiries; ENQUIRIES-SPEC.md, 6 Dec 2026).
 * Pure, with the clock passed in. The apps hold the same lists and limits in
 * packages/core/src/enquiries.ts (enquiries.parity.test.ts keeps them in
 * step).
 *
 * Owner decisions this file carries:
 *
 *   - An enquiry is the garage's own, like its Garage Book customers.
 *   - "Book it" at the garage makes a Garage Book job that holds its Detlio
 *     slot (garage_jobs.holds_detlio_slot): the time is gone for Detlio
 *     customers too. Plain walk-ins still never touch Detlio slots.
 *   - Anti-bypass (decision 5): a phone that has a paid Detlio booking at
 *     this garage books on Detlio, through the online link.
 *   - Pushes and the thread's system lines carry no customer's name or phone.
 */
import {
  istDateKey,
  istSlotShortLabel,
  istTimeLabel,
  addDays,
  istDayLabel,
} from './ist.js'

export const ENQUIRY_SOURCES = [
  'instagram_dm',
  'instagram_comment',
  'whatsapp',
  'call',
  'walk_in',
  'referral',
  'other',
  'import',
  'shared',
] as const
export type EnquirySource = (typeof ENQUIRY_SOURCES)[number]

/**
 * What a garage types in by hand ("Add an enquiry"), in the picker's order.
 * WhatsApp is a chat on the garage's own phone, typed in or (part B) shared
 * to Detlio from WhatsApp; Shared is anything shared from another app.
 */
export const MANUAL_SOURCES = [
  'call',
  'walk_in',
  'whatsapp',
  'referral',
  'other',
  'shared',
] as const
export type ManualSource = (typeof MANUAL_SOURCES)[number]

export const ENQUIRY_STATUSES = [
  'new',
  'replied',
  'follow_up',
  'booked',
  'lost',
] as const
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number]

/** Still being worked on: neither booked nor lost. */
export const OPEN_STATUSES = ['new', 'replied', 'follow_up'] as const

export const LOST_REASONS = ['price', 'quiet', 'area', 'other'] as const
export type LostReason = (typeof LOST_REASONS)[number]

/** The inbox's tabs: New / Follow up / Booked / All. */
export const ENQUIRY_TABS = ['new', 'follow_up', 'booked', 'all'] as const
export type EnquiryTab = (typeof ENQUIRY_TABS)[number]

/**
 * The source chips. Instagram is DMs and comments together; the rest are one
 * source each.
 */
export const SOURCE_GROUPS = [
  'instagram',
  'whatsapp',
  'call',
  'walk_in',
  'referral',
  'other',
  'import',
  'shared',
] as const
export type SourceGroup = (typeof SOURCE_GROUPS)[number]

export const ENQUIRY_LIMITS = {
  nameMax: 80,
  handleMax: 64,
  carMax: 60,
  serviceMax: 80,
  wantedMax: 80,
  noteMax: 500,
  /** An internal note in the thread. */
  messageMax: 1000,
  /** Enquiries one page of the inbox returns. */
  pageSize: 30,
  /** Rows one Excel or CSV list may hold. */
  importRowsMax: 2000,
  /** A follow-up may be set at most this far ahead. */
  followUpMaxDays: 366,
  /** A job booked from an enquiry, at least and at most, in minutes. */
  durationMin: 15,
  durationMax: 720,
  /** Days ahead "Book it" offers (today and the next six). */
  bookDays: 7,
} as const

/** The follow-up cron's sweep: at most this many a run, within this long. */
export const FOLLOW_UP_SWEEP = { batch: 50, budgetMs: 8_000 } as const

/** How long a job holds its slot when no service says: an hour, as a service with no duration (0064). */
export const DEFAULT_JOB_MINS = 60

export function sourceGroup(source: EnquirySource): SourceGroup {
  return source === 'instagram_dm' || source === 'instagram_comment'
    ? 'instagram'
    : source
}

export function sourcesIn(group: SourceGroup): EnquirySource[] {
  return group === 'instagram' ? ['instagram_dm', 'instagram_comment'] : [group]
}

/** The statuses a tab shows; null for All (every one). */
export function tabStatuses(tab: EnquiryTab): EnquiryStatus[] | null {
  switch (tab) {
    case 'new':
      return ['new']
    case 'follow_up':
      return ['replied', 'follow_up']
    case 'booked':
      return ['booked']
    case 'all':
      return null
  }
}

export function isOpen(status: EnquiryStatus): boolean {
  return (OPEN_STATUSES as readonly string[]).includes(status)
}

/**
 * Where an enquiry stands after the garage acts on it: a note or a follow-up
 * on a new one means it is being worked on; anything else stays.
 */
export function statusAfterAction(
  status: EnquiryStatus,
  action: 'note' | 'follow_up' | 'pay_link'
): EnquiryStatus {
  if (action === 'pay_link') return status === 'new' ? 'replied' : status
  if (action === 'follow_up')
    return status === 'new' || status === 'replied' ? 'follow_up' : status
  return status === 'new' ? 'follow_up' : status
}

/** A follow-up time the garage may set: from an hour ago to a year ahead. */
export function followUpRefusal(at: Date, now: Date): string | null {
  if (at.getTime() < now.getTime() - 60 * 60 * 1000)
    return 'Pick a time from now on.'
  if (
    at.getTime() >
    now.getTime() + ENQUIRY_LIMITS.followUpMaxDays * 86_400_000
  ) {
    return 'Pick a time within the next year.'
  }
  return null
}

/** Whether a follow-up is due by the end of today (IST). */
export function dueToday(followUpAt: Date | null, now: Date): boolean {
  if (!followUpAt) return false
  return istDateKey(followUpAt) <= istDateKey(now)
}

/** The first instant of tomorrow in IST: "due today" means before it. */
export function endOfTodayIst(now: Date): Date {
  return new Date(`${addDays(istDateKey(now), 1)}T00:00:00+05:30`)
}

export const LOST_REASON_WORDS: Record<LostReason, string> = {
  price: 'Price too high',
  quiet: 'Went quiet',
  area: 'Wrong area',
  other: 'Other reason',
}

// ─── The thread's system lines (English, as all server-built copy) ──────────

/** "Booked Sat 13 Dec, 9 AM by Ravi". `by` is the seat's first name, or null. */
export function bookedLine(at: Date, by: string | null): string {
  return `Booked ${istSlotShortLabel(at)}${by ? ` by ${firstName(by)}` : ''}`
}

/** "Pay link sent for Sat 13 Dec, 9 AM · Ceramic coating". */
export function payLinkLine(
  at: Date | null,
  services: string[],
  date: string
): string {
  const when = at
    ? istSlotShortLabel(at)
    : istDayLabel(new Date(`${date}T12:00:00+05:30`))
  return `Pay link sent for ${when}${services.length > 0 ? ` · ${services.join(', ')}` : ''}`
}

export function lostLine(reason: LostReason, by: string | null): string {
  return `Marked lost: ${LOST_REASON_WORDS[reason].toLowerCase()}${by ? ` · ${firstName(by)}` : ''}`
}

export function bookedByHandLine(by: string | null): string {
  return `Marked booked${by ? ` · ${firstName(by)}` : ''}`
}

export function reopenedLine(by: string | null): string {
  return `Opened again${by ? ` · ${firstName(by)}` : ''}`
}

export function givenToLine(to: string | null, by: string | null): string {
  if (!to) return `Nobody follows up now${by ? ` · ${firstName(by)}` : ''}`
  return `Given to ${firstName(to)}${by ? ` by ${firstName(by)}` : ''}`
}

export function jobCancelledLine(at: Date): string {
  return `The booking for ${istSlotShortLabel(at)} was cancelled`
}

export function jobMovedLine(at: Date): string {
  return `The booking moved to ${istSlotShortLabel(at)}`
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name
}

// ─── The WhatsApp a pay link goes in ────────────────────────────────────────

/**
 * "Hi Karthik, book Ceramic coating at Sample Car Care for Sat 13 Dec, 9 AM
 * here: <url>". The garage sends it from its own WhatsApp; it is the Detlio
 * checkout, so the link is the point (unlike a reminder, which may not carry
 * one).
 */
export function payLinkMessage(values: {
  name: string | null
  services: string[]
  garage: string
  at: Date | null
  url: string
}): string {
  const hi = values.name?.trim() ? `Hi ${firstName(values.name)}` : 'Hi'
  const what =
    values.services.length > 0 ? values.services.join(', ') : 'your car'
  const when = values.at ? ` for ${istSlotShortLabel(values.at)}` : ''
  return `${hi}, book ${what} at ${values.garage.trim()}${when} here: ${values.url}`
}

/** The follow-up push's words, the same for every enquiry: nothing of the customer's. */
export const FOLLOW_UP_PUSH = {
  title: 'Time to follow up',
  body: 'An enquiry is waiting for your call or message.',
} as const

export function enquiryPath(enquiryId: string): string {
  return `/book/enquiries/${enquiryId}`
}

/** "Booked from an enquiry: Sat 13 Dec, 9 AM". The time only. */
export function bookedPushBody(at: Date, now: Date): string {
  return `Booked from an enquiry: ${istDateKey(at) === istDateKey(now) ? `today, ${istTimeLabel(at)}` : istSlotShortLabel(at)}`
}

/**
 * The inbox search split into what it looks in. A number (digits with
 * spaces, dashes or a +91) looks only in the phone, from three digits, the
 * +91 dropped; anything else looks only in the words (name, handle, car,
 * service, when), so "Creta 2023" never matches a phone with 2023 in it.
 */
export function searchTerms(q: string | null): {
  words: string | null
  digits: string | null
} {
  if (!q) return { words: null, digits: null }
  if (!/^[+\d\s-]+$/.test(q)) return { words: q, digits: null }
  let digits = q.replace(/\D/g, '')
  if (
    digits.length > 10 &&
    (q.trim().startsWith('+91') || digits.startsWith('91'))
  )
    digits = digits.slice(2)
  digits = digits.slice(-10)
  return { words: null, digits: digits.length >= 3 ? digits : null }
}
