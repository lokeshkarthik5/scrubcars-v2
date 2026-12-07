import { msg } from './i18n/translate'
import type { Vars } from './i18n/translate'

/**
 * Enquiries part B (0089): the rules and words both garage apps show for
 * Instagram and WhatsApp, the reply box and the automatic replies. The
 * server holds the same lists and limits in apps/server/src/lib/
 * enquiry-channels.ts and enquiry-automations.ts (enquiry-channels.parity
 * .test.ts keeps them in step). English here, marked with msg(); the screens
 * translate with t().
 */

export type Channel = 'instagram' | 'whatsapp'

// ─── Replying ────────────────────────────────────────────────────────────────

export const CHANNEL_LIMITS = {
  /** Instagram: bytes of UTF-8. */
  instagramBytes: 1000,
  /** WhatsApp: characters. */
  whatsappChars: 4096,
  /** A public reply under a comment, kept short on purpose. */
  publicReplyChars: 300,
} as const

const utf8 = new TextEncoder()

/**
 * How much of the channel's limit a reply uses: Instagram counts bytes
 * (an emoji or a Tamil letter is several), WhatsApp characters. `over` once
 * it can't go; `near` in the last tenth, when the box shows the count.
 */
export function replyLength(
  channel: Channel | 'public',
  text: string
): { used: number; max: number; over: boolean; near: boolean } {
  const trimmed = text.trim()
  const used =
    channel === 'instagram' ? utf8.encode(trimmed).length : [...trimmed].length
  const max =
    channel === 'instagram'
      ? CHANNEL_LIMITS.instagramBytes
      : channel === 'whatsapp'
        ? CHANNEL_LIMITS.whatsappChars
        : CHANNEL_LIMITS.publicReplyChars
  return { used, max, over: used > max, near: used > max * 0.9 }
}

/**
 * How long is left to reply, from the detail's `closesAt`: hours and
 * minutes, rounded down; null once it has closed (or there is no window).
 */
export function replyWindowLeft(
  closesAt: string | null | undefined,
  now: Date
): { hours: number; minutes: number } | null {
  if (!closesAt) return null
  const left = new Date(closesAt).getTime() - now.getTime()
  if (!Number.isFinite(left) || left <= 0) return null
  const totalMinutes = Math.floor(left / 60_000)
  return { hours: Math.floor(totalMinutes / 60), minutes: totalMinutes % 60 }
}

/**
 * "You can reply for 5 h 12 m" (or "for 12 m" in the last hour), as English
 * and its placeholders for t(); null once the window has closed.
 */
export function replyWindowWords(
  closesAt: string | null | undefined,
  now: Date
): { text: string; vars: Vars; short: string; shortVars: Vars } | null {
  const left = replyWindowLeft(closesAt, now)
  if (!left) return null
  if (left.hours === 0) {
    return {
      text: msg('You can reply for {minutes} m'),
      vars: { minutes: Math.max(1, left.minutes) },
      short: msg('{minutes} m to reply'),
      shortVars: { minutes: Math.max(1, left.minutes) },
    }
  }
  return {
    text: msg('You can reply for {hours} h {minutes} m'),
    vars: { hours: left.hours, minutes: left.minutes },
    short: msg('{hours} h to reply'),
    shortVars: { hours: left.hours },
  }
}

/** The closed reply box's line: reply in the channel's own app. */
export function windowClosedWords(channel: Channel): string {
  return channel === 'instagram'
    ? msg('Reply window closed — reply in the Instagram app')
    : msg('Reply window closed — reply in the WhatsApp Business app')
}

/** The send button: "Send on Instagram" / "Send on WhatsApp". */
export function sendOnWords(channel: Channel): string {
  return channel === 'instagram'
    ? msg('Send on Instagram')
    : msg('Send on WhatsApp')
}

/**
 * Where "Open in Instagram / WhatsApp" goes: the chat with them when we know
 * who (an Instagram username, a phone), else the app's inbox.
 */
export function openInAppUrl(
  channel: Channel,
  who: { handle: string | null; phone: string | null }
): string {
  if (channel === 'instagram') {
    return who.handle
      ? `https://ig.me/m/${encodeURIComponent(who.handle)}`
      : 'https://www.instagram.com/direct/inbox/'
  }
  return who.phone ? `https://wa.me/91${who.phone}` : 'https://wa.me/'
}

/** An id for one reply, made on the device, so a resend after a dropped answer sends it once. */
export function newReplyClientId(
  now: number = Date.now(),
  random: () => number = Math.random
): string {
  const bits = Array.from({ length: 3 }, () =>
    Math.floor(random() * 0x100000000).toString(36)
  ).join('')
  return `rep-${now.toString(36)}-${bits}`.slice(0, 64)
}

// ─── The thread ──────────────────────────────────────────────────────────────

export type Delivery = 'sending' | 'sent' | 'delivered' | 'read' | 'failed'

/** A sent line's ticks (WhatsApp tells us delivered and read; Instagram only sent). */
export function deliveryOf(status: string): Delivery | null {
  // 'pending': claimed and on its way to Meta (the security fix's send).
  if (status === 'pending') return 'sending'
  if (status === 'sent') return 'sent'
  if (status === 'delivered') return 'delivered'
  if (status === 'read') return 'read'
  if (status === 'failed') return 'failed'
  return null
}

export const DELIVERY_WORDS: Record<Delivery, string> = {
  sending: msg('Sending…'),
  sent: msg('Sent'),
  delivered: msg('Delivered'),
  read: msg('Read'),
  failed: msg('Not delivered'),
}

/**
 * Why a WhatsApp line wasn't delivered, from Meta's code on it
 * (`meta_<code>`): plain words, or a general line.
 */
export function failureWords(errorCode: string | null | undefined): string {
  const code = /^meta_(\d+)/.exec(errorCode ?? '')?.[1]
  if (code === '131047')
    return msg('More than 24 hours since their last message.')
  if (code === '131026')
    return msg('WhatsApp couldn’t deliver it to this number.')
  if (code === '130429' || code === '131056')
    return msg('Too many messages at once. Send it again in a minute.')
  if (code === '131049')
    return msg('WhatsApp held it back to keep their chat from filling up.')
  if (code === '131050') return msg('They’ve stopped messages from businesses.')
  return msg('Meta didn’t deliver it. Try again, or reply in the app.')
}

/** The small label over a line that went some other way than a plain reply. */
export function lineKindWords(line: {
  direction: 'in' | 'out'
  kind: string
  replyKind?: string | null
  automation?: string | null
}): string | null {
  if (line.direction === 'in')
    return line.kind === 'comment' ? msg('Comment') : null
  if (line.kind === 'auto' || line.automation) return msg('Automatic reply')
  if (line.replyKind === 'public_reply') return msg('Public reply')
  if (line.replyKind === 'private_reply') return msg('Private reply')
  if (line.replyKind === 'template') return msg('WhatsApp template')
  return null
}

// ─── Errors ──────────────────────────────────────────────────────────────────

/** `?error=` after Instagram's login (CONNECT_ERRORS on the server), as the Connect page says it. */
export const CONNECT_ERRORS = [
  'ig_cancelled',
  'ig_expired',
  'ig_failed',
  'ig_no_account',
  'ig_messages_off',
  'ig_not_professional',
  'ig_taken',
  'ig_off',
] as const
export type ConnectError = (typeof CONNECT_ERRORS)[number]

export const CONNECT_ERROR_WORDS: Record<
  ConnectError,
  { title: string; body: string }
> = {
  ig_cancelled: {
    title: msg('Instagram wasn’t connected'),
    body: msg(
      'The Instagram sign-in was closed before it finished. Try again when you’re ready.'
    ),
  },
  ig_expired: {
    title: msg('That took too long'),
    body: msg('The sign-in link ran out. Tap Connect Instagram again.'),
  },
  ig_failed: {
    title: msg('Instagram didn’t finish connecting'),
    body: msg('Try again in a minute.'),
  },
  ig_no_account: {
    title: msg('No Instagram account found'),
    body: msg(
      'Sign in with the Instagram account of your garage, or the Facebook login that manages it, then try again.'
    ),
  },
  ig_messages_off: {
    title: msg('Turn on “Allow access to messages”'),
    body: msg(
      'In Instagram, open Settings → Messages and story replies → Message controls, and turn on “Allow access to messages”. Then connect again.'
    ),
  },
  ig_not_professional: {
    title: msg('Switch to a business or creator account'),
    body: msg(
      'This Instagram account needs to be a Business or Creator account. In Instagram, open Settings → Account type and tools, switch it, then connect again.'
    ),
  },
  ig_taken: {
    title: msg('Already connected to another garage'),
    body: msg(
      'This Instagram account is connected to another garage on Detlio. Disconnect it there first.'
    ),
  },
  ig_off: {
    title: msg('Connecting Instagram isn’t switched on yet'),
    body: msg('Detlio will switch it on for your garage soon.'),
  },
}

export function connectErrorOf(
  value: string | null | undefined
): ConnectError | null {
  return (CONNECT_ERRORS as readonly string[]).includes(value ?? '')
    ? (value as ConnectError)
    : null
}

/**
 * The server's error codes for a reply, a draft or a connect, in words the
 * screens translate; null for a code not listed here (the screen then shows
 * the server's own message).
 */
export function channelErrorWords(
  code: string | null | undefined,
  channel: Channel | null
): string | null {
  switch (code) {
    case 'ENQUIRY_WINDOW_CLOSED':
      return windowClosedWords(channel ?? 'whatsapp')
    case 'ENQUIRY_RECONNECT':
      return channel === 'instagram'
        ? msg('Instagram signed Detlio out. Connect Instagram again.')
        : msg('WhatsApp signed Detlio out. Connect WhatsApp again.')
    case 'ENQUIRY_NOT_CONNECTED':
      return channel === 'instagram'
        ? msg('Connect Instagram to reply here.')
        : msg('Connect WhatsApp to reply here.')
    case 'ENQUIRY_RATE_LIMITED':
      return msg('Too many messages at once. Wait a minute and send again.')
    case 'ENQUIRY_CHANNEL_UNAVAILABLE':
      return msg('Couldn’t reach Meta. Try again in a minute.')
    case 'ENQUIRY_SEND_FAILED':
      return msg(
        'Meta didn’t take that message. Try again, or reply in the app.'
      )
    case 'ENQUIRY_UNDELIVERABLE':
      return msg('WhatsApp couldn’t deliver it to this number.')
    case 'ENQUIRY_IG_MESSAGES_OFF':
      return msg(
        'Instagram is blocking messages from Detlio. In Instagram, open Settings → Messages and story replies → Message controls, and turn on “Allow access to messages”.'
      )
    case 'ENQUIRY_IG_NOT_PROFESSIONAL':
      return msg(
        'This Instagram account needs to be a Business or Creator account. Switch it in Instagram, then connect again.'
      )
    case 'ENQUIRY_NO_CHANNEL':
      return msg(
        'This enquiry didn’t come from a connected Instagram or WhatsApp. Call or message them yourself.'
      )
    case 'ENQUIRY_NO_COMMENT':
      return msg('There’s no comment to reply to.')
    case 'ENQUIRY_AI_OFF':
      return msg('Turn on AI in Automatic replies first.')
    case 'AI_UNAVAILABLE':
      return msg(
        'Couldn’t write a draft just now. Try again, or type your reply.'
      )
    case 'ENQUIRY_NOTHING_TO_ANSWER':
      return msg('There’s no message from them to answer yet.')
    case 'ENQUIRY_IG_PICK_EXPIRED':
      return msg('Connect Instagram again to pick an account.')
    case 'ENQUIRY_IG_TAKEN':
      return msg(
        'This Instagram account is connected to another garage on Detlio.'
      )
    case 'ENQUIRY_WA_TAKEN':
      return msg(
        'This WhatsApp number is connected to another garage on Detlio.'
      )
    case 'ENQUIRY_WA_NO_NUMBER':
      return msg('Pick a WhatsApp number in the last step, then try again.')
    case 'ENQUIRY_WA_CONNECT_FAILED':
      return msg('WhatsApp didn’t finish connecting. Try again in a minute.')
    case 'ENQUIRY_WA_PIN_MISMATCH':
      return msg(
        'WhatsApp asked for a PIN Detlio doesn’t have. In WhatsApp Manager, turn off two-step verification for this number, then connect again.'
      )
    case 'ENQUIRY_WA_NUMBER_MISMATCH':
      return msg(
        'That number isn’t in the WhatsApp account you picked. Connect again and choose the account your number is in.'
      )
    case 'ENQUIRY_CONNECT_EXPIRED':
      return msg('That took too long — tap Connect again.')
    case 'ENQUIRY_CONNECT_OTHER_GARAGE':
      return msg(
        'This link was started by a different garage. Start the connection from your own account.'
      )
    case 'ENQUIRY_REPLY_SENDING':
      return msg('Still sending — wait a moment.')
    case 'ENQUIRY_IG_FAILED':
      return msg('Instagram didn’t finish connecting. Try again in a minute.')
    case 'ENQUIRY_HANDOFF_EXPIRED':
      return msg('This link has expired. Start again from Detlio.')
    case 'ENQUIRY_IG_OFF':
      return msg('Connecting Instagram isn’t switched on yet.')
    case 'ENQUIRY_WA_OFF':
      return msg('Connecting WhatsApp isn’t switched on yet.')
    case 'RATE_LIMITED':
      return msg(
        'That’s a lot of drafts this hour. Type your reply, or try again later.'
      )
    default:
      return null
  }
}

// ─── Connecting ──────────────────────────────────────────────────────────────

/** A WhatsApp template's status at Meta, in the garage's words, and its tone. */
export function templateStatusWords(status: string): {
  text: string
  tone: 'good' | 'wait' | 'bad'
} {
  const value = status.toUpperCase()
  if (value === 'APPROVED') return { text: msg('Approved'), tone: 'good' }
  if (value === 'REJECTED' || value === 'DISABLED')
    return { text: msg('Rejected'), tone: 'bad' }
  if (value === 'PAUSED') return { text: msg('Paused'), tone: 'bad' }
  if (value === 'NOT_CREATED') return { text: msg('Not made yet'), tone: 'bad' }
  return { text: msg('Waiting for Meta'), tone: 'wait' }
}

/** Detlio's two templates, as the screens name them. */
export const TEMPLATE_NAMES: Record<string, string> = {
  detlio_booking_confirmed: msg('Booking confirmation'),
  detlio_booking_reminder: msg('Day-before reminder'),
}

/** Which automation each template carries outside the 24 hours. */
export const TEMPLATE_OF: Partial<Record<AutomationKey, string>> = {
  booking_confirmation: 'detlio_booking_confirmed',
  day_before_reminder: 'detlio_booking_reminder',
}

/**
 * Embedded Signup's message to the page (window `message` events): only from
 * Facebook, only WA_EMBEDDED_SIGNUP. Returns what the page needs, or null
 * for anything else (other origins, other messages, bad JSON).
 */
export function readSignupMessage(
  origin: string,
  data: unknown
):
  | {
      event:
        | 'FINISH'
        | 'FINISH_ONLY_WABA'
        | 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING'
      wabaId: string
      phoneNumberId: string | null
      businessId: string | null
    }
  | { event: 'CANCEL' | 'ERROR'; step: string | null }
  | null {
  let host: string
  try {
    host = new URL(origin).hostname
  } catch {
    return null
  }
  if (host !== 'facebook.com' && !host.endsWith('.facebook.com')) return null
  let payload: unknown = data
  if (typeof data === 'string') {
    try {
      payload = JSON.parse(data)
    } catch {
      return null
    }
  }
  const message = payload as {
    type?: unknown
    event?: unknown
    data?: Record<string, unknown>
  } | null
  if (!message || message.type !== 'WA_EMBEDDED_SIGNUP') return null
  const facts = message.data ?? {}
  const id = (value: unknown) =>
    typeof value === 'string' && /^\d{1,40}$/.test(value) ? value : null
  if (
    message.event === 'FINISH' ||
    message.event === 'FINISH_ONLY_WABA' ||
    message.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING'
  ) {
    const wabaId = id(facts.waba_id)
    if (!wabaId) return null
    return {
      event: message.event,
      wabaId,
      phoneNumberId: id(facts.phone_number_id),
      businessId: id(facts.business_id),
    }
  }
  if (message.event === 'CANCEL' || message.event === 'ERROR') {
    return {
      event: message.event,
      step: typeof facts.current_step === 'string' ? facts.current_step : null,
    }
  }
  return null
}

// ─── Automatic replies ───────────────────────────────────────────────────────

export const AUTOMATION_KEYS = [
  'closed_hours',
  'price_comment',
  'follow_up_nudge',
  'booking_confirmation',
  'day_before_reminder',
  'thanks',
] as const
export type AutomationKey = (typeof AUTOMATION_KEYS)[number]

export const AUTOMATION_VARIABLES = [
  'name',
  'service',
  'date',
  'time',
  'garage',
  'link',
] as const
export type AutomationVariable = (typeof AUTOMATION_VARIABLES)[number]

export const AUTOMATION_LIMITS = {
  textMax: 1000,
  publicReplyMax: 300,
} as const

/** Each automatic reply's name and the line saying when it goes, as the mockup words them. */
export const AUTOMATION_WORDS: Record<
  AutomationKey,
  { title: string; when: string }
> = {
  closed_hours: {
    title: msg('Instant reply when you’re closed'),
    when: msg('Instagram and WhatsApp · outside your hours, once in 12 hours'),
  },
  price_comment: {
    title: msg('“Price?” comments get a DM'),
    when: msg('Comments with price, rate, cost, how much'),
  },
  follow_up_nudge: {
    title: msg('Remind me to follow up'),
    when: msg('If they go quiet for 20 hours, before the reply window closes'),
  },
  booking_confirmation: {
    title: msg('Booking confirmation'),
    when: msg(
      'When you book it from the enquiry, or their online booking is paid'
    ),
  },
  day_before_reminder: {
    title: msg('Day-before reminder'),
    when: msg('WhatsApp · the evening before'),
  },
  thanks: {
    title: msg('Thank you message'),
    when: msg('2 hours after the job is marked done'),
  },
}

/** What each variable becomes, for the chips' labels and the preview. */
export const VARIABLE_WORDS: Record<AutomationVariable, string> = {
  name: msg('Their name'),
  service: msg('Service'),
  date: msg('Date'),
  time: msg('Time'),
  garage: msg('Your garage'),
  link: msg('Your Detlio page'),
}

/** The preview's made-up values (never a real customer). */
export const PREVIEW_VALUES: Record<AutomationVariable, string> = {
  name: 'Karthik',
  service: 'Foam wash',
  date: 'Sat 13 Dec',
  time: '10 AM',
  garage: 'Sample Car Care',
  link: 'detlio.com/garage/…',
}

/**
 * The preview's values for one rule, with this garage's own name, so the owner
 * reads their reply as it is sent. The closed-hours reply's {time} is
 * "at 10 AM" there (the server's openingWords), not a bare time.
 */
export function previewValuesFor(
  garage: string | null | undefined,
  key?: AutomationKey
): Record<AutomationVariable, string> {
  const name = garage?.trim()
  return {
    ...PREVIEW_VALUES,
    ...(name ? { garage: name } : {}),
    ...(key === 'closed_hours' ? { time: `at ${PREVIEW_VALUES.time}` } : {}),
  }
}

export type AutomationProblem = { text: string; vars?: Vars }

/**
 * Why a rule's text can't be saved, or null: the server's own check
 * (automationTextProblem), so the box says it before Save does.
 */
export function automationTextProblem(
  text: string,
  allowed: readonly string[]
): AutomationProblem | null {
  const trimmed = text.trim()
  if (!trimmed) return { text: msg('Type the message, or turn this off.') }
  if ([...trimmed].length > AUTOMATION_LIMITS.textMax)
    return { text: msg('Keep it under 1,000 characters.') }
  for (const match of trimmed.matchAll(/\{([^{}]*)\}/g)) {
    const name = match[1]!.trim()
    if (!allowed.includes(name)) {
      return {
        text: msg('{variable} can’t be filled in here. Use {allowed}.'),
        vars: {
          variable: `{${name}}`,
          allowed: allowed.map((v) => `{${v}}`).join(', '),
        },
      }
    }
  }
  if (/[{}]/.test(trimmed.replace(/\{[a-z]+\}/g, '')))
    return {
      text: msg('A { or } is left on its own. Write variables like {name}.'),
    }
  return null
}

/** The public reply under a "price?" comment: at most 300 characters. */
export function publicReplyProblem(text: string): AutomationProblem | null {
  const trimmed = text.trim()
  if (!trimmed) return { text: msg('Type the public reply, or turn it off.') }
  if ([...trimmed].length > AUTOMATION_LIMITS.publicReplyMax)
    return { text: msg('Keep the public reply under 300 characters.') }
  return automationTextProblem(trimmed, ['name', 'garage', 'link'])
}

/** The preview: the variables filled with made-up values, tidied as the server tidies a send. */
export function previewAutomation(
  text: string,
  values: Partial<Record<AutomationVariable, string>> = PREVIEW_VALUES
): string {
  return text
    .replace(/\{([a-z]+)\}/g, (all, name: string) =>
      (AUTOMATION_VARIABLES as readonly string[]).includes(name)
        ? (values[name as AutomationVariable] ?? '')
        : all
    )
    .replace(/[ \t]+([,.!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

/** Put a variable chip's `{name}` into the text at the cursor (or the end), spaced. */
export function insertVariable(
  text: string,
  variable: AutomationVariable,
  at: number | null = null
): { text: string; cursor: number } {
  const position =
    at === null ? text.length : Math.max(0, Math.min(at, text.length))
  const before = text.slice(0, position)
  const after = text.slice(position)
  const token = `{${variable}}`
  const lead = before && !/\s$/.test(before) ? ' ' : ''
  const tail = after && !/^[\s,.!?]/.test(after) ? ' ' : ''
  const next = `${before}${lead}${token}${tail}${after}`
  return { text: next, cursor: before.length + lead.length + token.length }
}

// ─── Coming back from Meta's login ───────────────────────────────────────────

/**
 * Where the Connect screen stands after Meta's login (the B1 security fix):
 * the login never connects anything itself. It sends the garage back with
 * `?ig=finish&pending=<id>` (web or app) or, from the WhatsApp page opened
 * outside the app, `?wa=finish&pending=<id>` (app), and the signed-in
 * owner's screen finishes it (POST /connect/<channel>/finish { pending }).
 * `connected` / `choose` are how a finish turned out; `refused` is a finish
 * the server turned down, by its code.
 */
export type ConnectReturnState =
  | { kind: 'finish'; channel: Channel; pending: string }
  | { kind: 'connected'; channel: Channel }
  | { kind: 'choose' }
  | { kind: 'error'; error: ConnectError }
  | { kind: 'refused'; channel: Channel; code: string | null }

/** The server's one-time pending id: 32 random bytes, base64url (43 characters). */
const PENDING_ID = /^[A-Za-z0-9_-]{43}$/

/**
 * What the Connect screen was sent back with (`?ig=finish|wa=finish` with
 * `&pending=`, or `?error=`), on the web page and the app's deep link
 * alike; null for a plain visit (or anything else). The one place both
 * platforms read it.
 */
export function readConnectReturn(params: {
  ig?: string | null
  wa?: string | null
  error?: string | null
  pending?: string | null
}): ConnectReturnState | null {
  if (params.error) {
    return { kind: 'error', error: connectErrorOf(params.error) ?? 'ig_failed' }
  }
  const pending =
    params.pending && PENDING_ID.test(params.pending) ? params.pending : null
  if (!pending) return null
  if (params.ig === 'finish')
    return { kind: 'finish', channel: 'instagram', pending }
  if (params.wa === 'finish')
    return { kind: 'finish', channel: 'whatsapp', pending }
  return null
}

/** How a finish turned out, from the channels it answered with. */
export function connectFinished(
  channel: Channel,
  channels: { instagram: { status: string }; whatsapp: { status: string } }
): ConnectReturnState {
  if (channel === 'instagram' && channels.instagram.status === 'choosing')
    return { kind: 'choose' }
  return { kind: 'connected', channel }
}

/**
 * A finish the server turned down: Instagram's own refusals
 * (ENQUIRY_IG_TAKEN, _MESSAGES_OFF, _NOT_PROFESSIONAL, _FAILED…) say what to
 * do as the login's `?error=` would; anything else (another garage's link,
 * too late) is said by channelErrorWords.
 */
export function connectRefused(
  channel: Channel,
  code: string | null | undefined
): ConnectReturnState {
  const ig = code?.startsWith('ENQUIRY_IG_')
    ? connectErrorOf(code.slice('ENQUIRY_'.length).toLowerCase())
    : null
  if (ig && ig !== 'ig_off') return { kind: 'error', error: ig }
  return { kind: 'refused', channel, code: code ?? null }
}
