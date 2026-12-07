/**
 * Enquiries' automatic replies (0089; ENQUIRIES-SPEC.md part B). Pure, with
 * the clock passed in. modules/enquiry-channels sends them; this file says
 * which rule applies, when, and with what words.
 *
 * Owner defaults (6 Dec 2026): the closed-hours reply, the "price?" comment
 * DM, the follow-up nudge and the booking confirmation are ON; the
 * day-before reminder and the thanks are OFF until the garage turns them on.
 *
 * Every text is the GARAGE's own words, sent from the garage's own
 * Instagram or WhatsApp, with a few variables filled in ({name}, {service},
 * {date}, {time}, {garage}, {link}). They are not Detlio's copy, so
 * lib/copy-rules.ts does not police what a garage types; the defaults
 * below do pass it (enquiry-automations.test.ts), and say nothing about
 * Detlio sending anything later.
 *
 * Guard rails, whatever the garage sets:
 *   - every send is claimed first (unique per enquiry + rule + ref), so a
 *     retried webhook or a second sweep never sends twice;
 *   - at most one automatic message per contact per 6 hours, except the
 *     booking confirmation; the closed-hours reply at most once per 12 hours;
 *   - free text only inside the 24-hour window; WhatsApp outside it only an
 *     approved utility template (confirmation, reminder); otherwise nothing,
 *     and a system line says it couldn't go;
 *   - nothing while the connection needs reconnecting.
 */
import { addDays, istDateKey, istDayLabel, istParts, istTimeLabel } from './ist.js'

export const AUTOMATION_KEYS = [
  'closed_hours',
  'price_comment',
  'follow_up_nudge',
  'booking_confirmation',
  'day_before_reminder',
  'thanks',
] as const
export type AutomationKey = (typeof AUTOMATION_KEYS)[number]

export const AUTOMATION_VARIABLES = ['name', 'service', 'date', 'time', 'garage', 'link'] as const
export type AutomationVariable = (typeof AUTOMATION_VARIABLES)[number]

export interface AutomationRule {
  enabled: boolean
  /** The garage's words; null for the nudge (a push to the garage, not a message). */
  text: string | null
  /** The variables this rule can fill. */
  variables: readonly AutomationVariable[]
  settings: Record<string, unknown>
}

/** What a garage gets before it changes anything. */
export const AUTOMATION_DEFAULTS: Record<AutomationKey, AutomationRule> = {
  closed_hours: {
    enabled: true,
    text: 'Hi {name}, thanks for your message! {garage} is closed right now. We open {time} and will reply then.',
    variables: ['name', 'garage', 'time', 'link'],
    settings: {},
  },
  price_comment: {
    enabled: true,
    text: 'Hi {name}, thanks for asking! Our services and prices are here: {link}. Send your car model and we can tell you the exact price.',
    variables: ['name', 'garage', 'link'],
    settings: { publicReply: true, publicReplyText: 'Sent you a DM with the prices.' },
  },
  follow_up_nudge: {
    enabled: true,
    text: null,
    variables: [],
    settings: {},
  },
  booking_confirmation: {
    enabled: true,
    text: 'Hi {name}, your {service} at {garage} is booked for {date}, {time}. See you then!',
    variables: ['name', 'service', 'date', 'time', 'garage', 'link'],
    settings: {},
  },
  day_before_reminder: {
    enabled: false,
    text: 'Hi {name}, a reminder that your {service} at {garage} is tomorrow at {time}.',
    variables: ['name', 'service', 'time', 'garage'],
    settings: {},
  },
  thanks: {
    enabled: false,
    text: 'Thanks for coming to {garage} today, {name}! We hope your car looks great.',
    variables: ['name', 'service', 'garage', 'link'],
    settings: {},
  },
}

export const AUTOMATION_LIMITS = {
  textMax: 1000,
  publicReplyMax: 300,
  /** One automatic message per contact in this long, confirmations apart. */
  capMs: 6 * 60 * 60 * 1000,
  /** The closed-hours reply, at most once in this long. */
  closedHoursEveryMs: 12 * 60 * 60 * 1000,
  /** The nudge: the customer's last message this old, still unanswered. */
  nudgeAfterMs: 20 * 60 * 60 * 1000,
  /** The thanks: this long after the job is marked done… */
  thanksAfterMs: 2 * 60 * 60 * 1000,
  /** …and not for a job done longer ago than this. */
  thanksUntilMs: 26 * 60 * 60 * 1000,
  /** The reminder goes the evening before, between these IST hours. */
  reminderFromHour: 18,
  reminderUntilHour: 22,
} as const

/** The sweep's share of each 10-minute ops run. */
export const AUTOMATION_SWEEP = { batch: 50, budgetMs: 8_000 } as const

/** The WhatsApp utility templates Detlio makes on a garage's account. Never start or end with a variable. */
export const WHATSAPP_TEMPLATES = {
  detlio_booking_confirmed: {
    body: 'Your booking for {{1}} on {{2}} at {{3}} is confirmed. Reply here if you need to change it.',
    examples: ['Foam Wash', 'Sat 13 Dec, 10 AM', 'Sample Car Care'],
  },
  detlio_booking_reminder: {
    body: 'Reminder: your {{1}} is tomorrow at {{2}} with {{3}}. Reply here if you need to change it.',
    examples: ['Foam Wash', '10 AM', 'Sample Car Care'],
  },
} as const
export type WhatsAppTemplateName = keyof typeof WHATSAPP_TEMPLATES
export const TEMPLATE_LANGUAGE = 'en'

// ─── The garage's words ──────────────────────────────────────────────────────

/** Why a rule's text can't be saved, or null. */
export function automationTextProblem(key: AutomationKey, text: string): string | null {
  const trimmed = text.trim()
  if (!trimmed) return 'Type the message, or turn this off.'
  if ([...trimmed].length > AUTOMATION_LIMITS.textMax) return 'Keep it under 1,000 characters.'
  const allowed = AUTOMATION_DEFAULTS[key].variables
  for (const match of trimmed.matchAll(/\{([^{}]*)\}/g)) {
    const name = match[1]!.trim()
    if (!(allowed as readonly string[]).includes(name)) {
      return `{${name}} can’t be filled in here. Use ${allowed.map((v) => `{${v}}`).join(', ')}.`
    }
  }
  if (/[{}]/.test(trimmed.replace(/\{[a-z]+\}/g, ''))) return 'A { or } is left on its own. Write variables like {name}.'
  return null
}

export type AutomationValues = Partial<Record<AutomationVariable, string | null>>

/** Fill the variables; a missing name reads "there" ("Hi there"), anything else missing is left out tidily. */
export function renderAutomation(text: string, values: AutomationValues): string {
  const filled = text.replace(/\{([a-z]+)\}/g, (_all, name: string) => {
    const value = values[name as AutomationVariable]?.trim()
    if (value) return value
    if (name === 'name') return 'there'
    if (name === 'service') return 'car service'
    return ''
  })
  return filled
    .replace(/[ \t]+([,.!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/,\s*,/g, ',')
    .trim()
}

/** The first name, for {name}. */
export function firstNameOf(name: string | null | undefined): string | null {
  const first = (name ?? '').trim().split(/\s+/)[0]
  return first ? first.slice(0, 40) : null
}

// ─── "price?" comments ───────────────────────────────────────────────────────

const PRICE_WORDS = /(^|[^a-z])(prices?|rates?|costs?|charges?|evlo|evvalo|evvalavu|evalo|how\s*much)([^a-z]|$)/
const TAMIL_PRICE_WORDS = ['எவ்வளவு', 'விலை']

/** Whether a comment asks the price (English, Tanglish, Tamil), any case or spacing. */
export function asksPrice(text: string): boolean {
  const lower = text.toLowerCase()
  if (PRICE_WORDS.test(lower)) return true
  const squashed = lower.replace(/\s+/g, '')
  return squashed.includes('howmuch') || TAMIL_PRICE_WORDS.some((word) => squashed.includes(word))
}

// ─── Opening hours ───────────────────────────────────────────────────────────

export interface WeekHours {
  /** 0 = Sunday, as vendor_working_hours. */
  dayOfWeek: number
  openTime: string
  closeTime: string
  isClosed: boolean
}

const minutesOf = (time: string) => {
  const [h, m] = time.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

/**
 * Whether the garage is open at `now` (IST): its weekly hours for the day,
 * not a holiday. A garage with no hours at all is taken as open (nothing to
 * say it is closed), so it never gets a "we're closed" it didn't ask for.
 */
export function openAt(now: Date, hours: readonly WeekHours[], holidays: ReadonlySet<string>): boolean {
  if (hours.length === 0) return true
  if (holidays.has(istDateKey(now))) return false
  const p = istParts(now)
  const today = hours.find((row) => row.dayOfWeek === p.weekday)
  if (!today || today.isClosed) return false
  const minute = p.hour * 60 + p.minute
  return minute >= minutesOf(today.openTime) && minute < minutesOf(today.closeTime)
}

/** When it opens next (within two weeks), or null. */
export function nextOpening(now: Date, hours: readonly WeekHours[], holidays: ReadonlySet<string>): Date | null {
  const todayKey = istDateKey(now)
  for (let i = 0; i < 14; i += 1) {
    const key = addDays(todayKey, i)
    if (holidays.has(key)) continue
    const weekday = new Date(`${key}T12:00:00+05:30`).getUTCDay()
    const row = hours.find((h) => h.dayOfWeek === weekday)
    if (!row || row.isClosed) continue
    const opens = new Date(`${key}T${row.openTime.slice(0, 5)}:00+05:30`)
    if (opens.getTime() > now.getTime()) return opens
  }
  return null
}

/** "at 9 AM", "tomorrow at 9 AM", "on Mon 15 Dec at 9 AM": for {time} in the closed-hours reply. */
export function openingWords(opens: Date | null, now: Date): string {
  if (!opens) return 'soon'
  const today = istDateKey(now)
  const day = istDateKey(opens)
  if (day === today) return `at ${istTimeLabel(opens)}`
  if (day === addDays(today, 1)) return `tomorrow at ${istTimeLabel(opens)}`
  return `on ${istDayLabel(opens)} at ${istTimeLabel(opens)}`
}

// ─── Timing for the sweeps ───────────────────────────────────────────────────

/** Whether now is the evening before (18:00–21:59 IST): the reminder's hours. Returns tomorrow's IST date key, or null. */
export function reminderDay(now: Date): string | null {
  const p = istParts(now)
  if (p.hour < AUTOMATION_LIMITS.reminderFromHour || p.hour >= AUTOMATION_LIMITS.reminderUntilHour) return null
  return addDays(istDateKey(now), 1)
}

/** Whether a job marked done at `doneAt` is due its thanks now. */
export function thanksDue(doneAt: Date, now: Date): boolean {
  const age = now.getTime() - doneAt.getTime()
  return age >= AUTOMATION_LIMITS.thanksAfterMs && age < AUTOMATION_LIMITS.thanksUntilMs
}

/** Whether an unanswered enquiry is due its nudge: their last message 20 h+ old, the window still open. */
export function nudgeDue(lastInboundAt: Date, now: Date): boolean {
  const age = now.getTime() - lastInboundAt.getTime()
  return age >= AUTOMATION_LIMITS.nudgeAfterMs && age < 24 * 60 * 60 * 1000
}

/**
 * Whether the caps let this rule send to this contact now, given when the
 * last automatic messages went (this rule's, and any rule's but the
 * confirmation).
 */
export function capAllows(
  key: AutomationKey,
  now: Date,
  last: { anyCapped: Date | null; sameRule: Date | null }
): boolean {
  if (key === 'booking_confirmation' || key === 'follow_up_nudge') return true
  if (last.anyCapped && now.getTime() - last.anyCapped.getTime() < AUTOMATION_LIMITS.capMs) return false
  if (
    key === 'closed_hours' &&
    last.sameRule &&
    now.getTime() - last.sameRule.getTime() < AUTOMATION_LIMITS.closedHoursEveryMs
  ) {
    return false
  }
  return true
}

/** "Sat 13 Dec" and "10 AM" for a booked time. */
export function bookedWords(at: Date): { date: string; time: string } {
  return { date: istDayLabel(at), time: istTimeLabel(at) }
}

/** The system line when an automatic message couldn't go. Never the customer's name. */
export function couldNotSendLine(key: AutomationKey, reason: 'window' | 'template' | 'error' | 'reconnect'): string {
  const what: Record<AutomationKey, string> = {
    closed_hours: 'closed-hours reply',
    price_comment: 'price reply',
    follow_up_nudge: 'follow-up reminder',
    booking_confirmation: 'booking confirmation',
    day_before_reminder: 'day-before reminder',
    thanks: 'thank-you message',
  }
  const why: Record<typeof reason, string> = {
    window: 'their last message was over 24 hours ago',
    template: 'the WhatsApp template isn’t approved yet',
    error: 'Meta didn’t take it',
    reconnect: 'the account needs connecting again',
  }
  return `Couldn’t send the ${what[key]}: ${why[reason]}`
}
