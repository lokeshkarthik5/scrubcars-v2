import { msg } from './i18n/translate'
import { addDays, istDateKey } from './garage-book'

/**
 * Enquiries (0088): the lists, limits and words both garage apps show. The
 * server holds the same lists in apps/server/src/lib/enquiries.ts
 * (enquiries.parity.test.ts keeps them in step). English here, marked with
 * msg(); the screens translate with t().
 */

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

/** What a garage types in by hand, in the picker's order. */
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

export const OPEN_STATUSES = ['new', 'replied', 'follow_up'] as const

export const LOST_REASONS = ['price', 'quiet', 'area', 'other'] as const
export type LostReason = (typeof LOST_REASONS)[number]

export const ENQUIRY_TABS = ['new', 'follow_up', 'booked', 'all'] as const
export type EnquiryTab = (typeof ENQUIRY_TABS)[number]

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

export const ENQUIRY_IMPORT_FIELDS = [
  'name',
  'phone',
  'car',
  'service',
  'note',
  'askedOn',
  'followUp',
] as const
export type EnquiryImportField = (typeof ENQUIRY_IMPORT_FIELDS)[number]

export const ENQUIRY_LIMITS = {
  nameMax: 80,
  handleMax: 64,
  carMax: 60,
  serviceMax: 80,
  wantedMax: 80,
  noteMax: 500,
  messageMax: 1000,
  pageSize: 30,
  importRowsMax: 2000,
  followUpMaxDays: 366,
  durationMin: 15,
  durationMax: 720,
  bookDays: 7,
} as const

export const DEFAULT_JOB_MINS = 60

export function isOpen(status: EnquiryStatus): boolean {
  return (OPEN_STATUSES as readonly string[]).includes(status)
}

// ─── Words ───────────────────────────────────────────────────────────────────

export const TAB_LABELS: Record<EnquiryTab, string> = {
  new: msg('New'),
  follow_up: msg('Follow up'),
  booked: msg('Booked'),
  all: msg('All'),
}

/** A source chip's and a card's word for where it came from. */
export const SOURCE_LABELS: Record<SourceGroup, string> = {
  instagram: msg('Instagram'),
  whatsapp: msg('WhatsApp'),
  call: msg('Phone call'),
  walk_in: msg('Walk-in'),
  referral: msg('Referral'),
  other: msg('Other'),
  import: msg('From a list'),
  shared: msg('Shared'),
}

/** The chips over the inbox: "Calls" rather than "Call". */
export const SOURCE_CHIP_LABELS: Record<SourceGroup, string> = {
  instagram: msg('Instagram'),
  whatsapp: msg('WhatsApp'),
  call: msg('Calls'),
  walk_in: msg('Walk-ins'),
  referral: msg('Referrals'),
  other: msg('Other'),
  import: msg('From a list'),
  shared: msg('Shared'),
}

/** The finer word on a card: an Instagram DM or a comment. */
export function sourceLabel(source: EnquirySource): string {
  if (source === 'instagram_dm') return msg('Instagram DM')
  if (source === 'instagram_comment') return msg('Instagram comment')
  return SOURCE_LABELS[source]
}

export function sourceGroup(source: EnquirySource): SourceGroup {
  return source === 'instagram_dm' || source === 'instagram_comment'
    ? 'instagram'
    : source
}

/** "Add an enquiry"'s six picks: the title and the line under it. */
export const MANUAL_SOURCE_PICKS: ReadonlyArray<{
  value: ManualSource
  title: string
  sub: string
}> = [
  { value: 'call', title: msg('Phone call'), sub: msg('Phoned you') },
  { value: 'walk_in', title: msg('Walk-in'), sub: msg('Came to the garage') },
  {
    value: 'whatsapp',
    title: msg('WhatsApp'),
    sub: msg('Messaged your phone'),
  },
  { value: 'referral', title: msg('Referral'), sub: msg('A friend sent them') },
  { value: 'other', title: msg('Other'), sub: msg('Anything else') },
  { value: 'shared', title: msg('Shared'), sub: msg('From another app') },
]

export const STATUS_LABELS: Record<EnquiryStatus, string> = {
  new: msg('New'),
  replied: msg('Replied'),
  follow_up: msg('Follow up'),
  booked: msg('Booked'),
  lost: msg('Lost'),
}

export const LOST_REASON_LABELS: Record<LostReason, string> = {
  price: msg('Price too high'),
  quiet: msg('Went quiet'),
  area: msg('Wrong area'),
  other: msg('Other reason'),
}

// ─── Who it is ───────────────────────────────────────────────────────────────

/** "98400 11223". */
export function spacedTen(phone: string): string {
  return phone.length === 10 ? `${phone.slice(0, 5)} ${phone.slice(5)}` : phone
}

/** Who asked, as a card names them: the name, else @handle, else the phone. Null when there is none. */
export function enquiryWho(enquiry: {
  name: string | null
  handle: string | null
  phone: string | null
}): string | null {
  return (
    enquiry.name?.trim() ||
    (enquiry.handle ? `@${enquiry.handle}` : null) ||
    (enquiry.phone ? spacedTen(enquiry.phone) : null)
  )
}

/**
 * A phone number handed to "Add an enquiry" (shared from WhatsApp, or a
 * link): ten digits with +91, spaces and dashes taken off. Anything that
 * doesn't come down to ten digits is kept as its digits, for the garage to
 * fix.
 */
export function prefillPhone(raw: string | null | undefined): string {
  let digits = (raw ?? '').replace(/\D/g, '')
  while (
    digits.length > 10 &&
    (digits.startsWith('0') || (digits.startsWith('91') && digits.length >= 12))
  ) {
    digits = digits.startsWith('0') ? digits.slice(1) : digits.slice(2)
  }
  return digits.slice(0, 15)
}

export interface EnquiryPrefill {
  name: string
  phone: string
  note: string
  source: ManualSource
}

/**
 * What "Add an enquiry" opens with: the URL's search params on the web
 * (`?name=&phone=&note=&source=`) or the route's params on the phone.
 * Unknown sources fall back to a call; text is cut to the field's length.
 */
export function enquiryPrefill(params: {
  name?: string | null
  phone?: string | null
  note?: string | null
  source?: string | null
}): EnquiryPrefill {
  const source = (MANUAL_SOURCES as readonly string[]).includes(
    params.source ?? ''
  )
    ? (params.source as ManualSource)
    : 'call'
  return {
    name: (params.name ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, ENQUIRY_LIMITS.nameMax),
    phone: prefillPhone(params.phone),
    note: (params.note ?? '').trim().slice(0, ENQUIRY_LIMITS.noteMax),
    source,
  }
}

/** Whether a typed phone is fine to save: empty, or ten digits starting 1–9 (+91 and spaces allowed). */
export function phoneLooksRight(raw: string): boolean {
  const digits = prefillPhone(raw)
  return digits === '' || /^[1-9]\d{9}$/.test(digits)
}

// ─── Time ────────────────────────────────────────────────────────────────────

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTH = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

/** "6 PM", "10:30 AM": a time in IST. */
export function timeLabel(at: Date): string {
  const ist = new Date(at.getTime() + 330 * 60_000)
  const h = ist.getUTCHours()
  const m = ist.getUTCMinutes()
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`
}

/** "Sat 13 Dec". */
function dayWords(dateKey: string): string {
  const [y, mo, d] = dateKey.split('-').map(Number) as [number, number, number]
  const dow = new Date(Date.UTC(y, mo - 1, d)).getUTCDay()
  return `${WEEKDAY[dow]} ${d} ${MONTH[mo - 1]}`
}

/** When a card says it came in: "2 min", "1 h", "Yesterday", "Sat 13 Dec". English; the screen translates the units. */
export function sinceWords(
  iso: string,
  now: Date
): {
  kind: 'now' | 'min' | 'hour' | 'yesterday' | 'day'
  n?: number
  day?: string
} {
  const at = new Date(iso)
  const mins = Math.floor((now.getTime() - at.getTime()) / 60_000)
  if (mins < 1) return { kind: 'now' }
  if (mins < 60) return { kind: 'min', n: mins }
  const today = istDateKey(now)
  const day = istDateKey(at)
  if (day === today) return { kind: 'hour', n: Math.floor(mins / 60) }
  if (day === addDays(today, -1)) return { kind: 'yesterday' }
  return { kind: 'day', day: dayWords(day) }
}

/** "Today, 6 PM", "Tomorrow, 10 AM", "Sat 13 Dec, 10 AM". `today`/`tomorrow` are the screen's words. */
export function whenWords(
  iso: string,
  now: Date,
  words: { today: string; tomorrow: string }
): string {
  const at = new Date(iso)
  const day = istDateKey(at)
  const today = istDateKey(now)
  const label =
    day === today
      ? words.today
      : day === addDays(today, 1)
        ? words.tomorrow
        : dayWords(day)
  return `${label}, ${timeLabel(at)}`
}

export type FollowUpChoice = 'evening' | 'tomorrow' | 'pick'

/**
 * The follow-up a choice means: this evening is 6 PM today (or in an hour,
 * once 6 PM has gone by); tomorrow and a picked day are 10 AM.
 */
export function followUpAt(
  choice: FollowUpChoice,
  now: Date,
  pickedDay?: string | null
): string | null {
  const today = istDateKey(now)
  if (choice === 'evening') {
    const six = new Date(`${today}T18:00:00+05:30`)
    return (
      six.getTime() > now.getTime()
        ? six
        : new Date(now.getTime() + 60 * 60_000)
    ).toISOString()
  }
  if (choice === 'tomorrow')
    return new Date(`${addDays(today, 1)}T10:00:00+05:30`).toISOString()
  if (!pickedDay || !/^\d{4}-\d{2}-\d{2}$/.test(pickedDay)) return null
  return new Date(`${pickedDay}T10:00:00+05:30`).toISOString()
}

/** The days "Book it" offers: today and the next six, with their seg labels ("Sat 13"). */
export function bookDays(now: Date): Array<{ key: string; label: string }> {
  const today = istDateKey(now)
  return Array.from({ length: ENQUIRY_LIMITS.bookDays }, (_, i) => {
    const key = addDays(today, i)
    const [y, mo, d] = key.split('-').map(Number) as [number, number, number]
    return {
      key,
      label: `${WEEKDAY[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()]} ${d}`,
    }
  })
}

/** "Sat 13 Dec · 9:00": the Book it bar's line. */
export function slotLine(iso: string): string {
  const at = new Date(iso)
  const ist = new Date(at.getTime() + 330 * 60_000)
  return `${dayWords(istDateKey(at))} · ${ist.getUTCHours() % 12 || 12}:${String(ist.getUTCMinutes()).padStart(2, '0')}`
}

/** An enquiry's own id for a manual add or a booking, made on the device, so a resend is the same one. */
export function newEnquiryClientId(
  prefix: 'enq' | 'enqbk' | 'imp',
  now: number = Date.now(),
  random: () => number = Math.random
): string {
  const bits = Array.from({ length: 3 }, () =>
    Math.floor(random() * 0x100000000).toString(36)
  ).join('')
  return `${prefix}-${now.toString(36)}-${bits}`.slice(
    0,
    prefix === 'imp' ? 40 : 64
  )
}

/** "+9 vs November", "−3 vs November", "Same as November". */
export function compareWords(
  now: number,
  before: number
): { kind: 'more' | 'fewer' | 'same'; n: number } {
  if (now === before) return { kind: 'same', n: 0 }
  return now > before
    ? { kind: 'more', n: now - before }
    : { kind: 'fewer', n: before - now }
}

/** The import screen's words for each field. */
export const IMPORT_FIELD_LABELS: Record<EnquiryImportField, string> = {
  name: msg('Name'),
  phone: msg('Phone'),
  car: msg('Car'),
  service: msg('Service'),
  note: msg('Note'),
  askedOn: msg('Asked on'),
  followUp: msg('Follow up'),
}
