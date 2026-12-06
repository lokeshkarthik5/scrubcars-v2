/**
 * Enquiries part B's rules for Instagram and WhatsApp (0089;
 * ENQUIRIES-SPEC.md, META-FACTS-DEC-2026.md). Pure, with the clock passed in.
 *
 *   - Replies: Instagram and WhatsApp allow free text only for 24 hours after
 *     the customer's last message. Outside it, Detlio refuses with
 *     ENQUIRY_WINDOW_CLOSED (Instagram's 7-day HUMAN_AGENT tag is not built;
 *     WhatsApp templates are for the automations only).
 *   - A comment gets one private reply (a DM), within 7 days of it; another
 *     DM only once they answer (which arrives as a DM enquiry).
 *   - Text limits: Instagram 1000 bytes (UTF-8), WhatsApp 4096 characters.
 *   - Meta's errors become Detlio codes; an auth error means the garage must
 *     reconnect (the connection is marked needs_reconnect).
 */
import { MetaError } from './meta-graph.js'
import type { EnquirySource } from './enquiries.js'

export type Channel = 'instagram' | 'whatsapp'

export const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000
export const COMMENT_REPLY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000

export const CHANNEL_LIMITS = {
  /** Instagram: bytes of UTF-8. */
  instagramBytes: 1000,
  /** WhatsApp: characters. */
  whatsappChars: 4096,
  /** A public reply under a comment, kept short on purpose. */
  publicReplyChars: 300,
} as const

/** Which channel an enquiry's source talks on, or null for one typed in. */
export function channelOfSource(source: EnquirySource): Channel | null {
  if (source === 'instagram_dm' || source === 'instagram_comment') return 'instagram'
  // A WhatsApp enquiry typed in by hand has no contact key; the caller checks.
  if (source === 'whatsapp') return 'whatsapp'
  return null
}

/** The 24-hour window after the customer's last message: open or not, and when it shuts. */
export function replyWindow(lastInboundAt: Date | null, now: Date): { open: boolean; closesAt: Date | null } {
  if (!lastInboundAt) return { open: false, closesAt: null }
  const closesAt = new Date(lastInboundAt.getTime() + REPLY_WINDOW_MS)
  return { open: closesAt.getTime() > now.getTime(), closesAt }
}

/** Whether a comment can still get its private reply. */
export function commentReplyOpen(commentAt: Date, now: Date): boolean {
  return now.getTime() - commentAt.getTime() < COMMENT_REPLY_WINDOW_MS
}

/** Why a reply's text can't go on this channel, or null. */
export function replyTextProblem(channel: Channel, text: string): string | null {
  const trimmed = text.trim()
  if (!trimmed) return 'Type a message first.'
  if (channel === 'instagram' && Buffer.byteLength(trimmed, 'utf8') > CHANNEL_LIMITS.instagramBytes) {
    return 'That’s too long for Instagram. Keep it under 1,000 characters.'
  }
  if (channel === 'whatsapp' && [...trimmed].length > CHANNEL_LIMITS.whatsappChars) {
    return 'That’s too long for WhatsApp. Keep it under 4,096 characters.'
  }
  return null
}

/** Ten national digits from a WhatsApp wa_id (91 + number), or null. */
export function phoneFromWaId(waId: string | null | undefined): string | null {
  if (!waId) return null
  const digits = waId.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) return digits.slice(2)
  return null
}

/** A name from Meta, tidied to fit the enquiry (80 characters), or null. */
export function contactNameFrom(raw: string | null | undefined): string | null {
  const name = (raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim()
  return name ? name.slice(0, 80) : null
}

/** An Instagram username as kept (64 characters, no @), or null. */
export function handleFrom(raw: string | null | undefined): string | null {
  const handle = (raw ?? '').trim().replace(/^@+/, '')
  return /^[A-Za-z0-9._]{1,64}$/.test(handle) ? handle : null
}

/** A message body as stored (4096 characters at most). */
export function storedBody(text: string): string {
  const chars = [...text.trim()]
  return chars.length > 4096 ? `${chars.slice(0, 4095).join('')}…` : chars.join('')
}

// ─── Meta's errors ───────────────────────────────────────────────────────────

export interface ChannelErrorView {
  status: 400 | 409 | 429 | 502 | 503
  code: string
  message: string
  /** The token no longer works: the connection needs the garage to connect again. */
  reconnect: boolean
}

const RECONNECT_SUBCODES = new Set([458, 459, 460, 463, 464, 467, 492])

/**
 * Meta's error on a send or a connect, as Detlio says it. Codes (Graph and
 * WhatsApp Cloud API):
 *
 *   190, 102, an OAuthException's session subcodes   token gone → reconnect
 *   200 (Instagram)          "Allow access to messages" is off in Instagram
 *   10 + 2018278 (Instagram) outside the reply window
 *   10 (otherwise)           the account isn't a business or creator one
 *   131047 (WhatsApp)        more than 24 hours since their last message
 *   130429, 131056, 4, 613   too many messages too fast
 *   131026                   the number can't receive it
 */
export function channelError(err: unknown, channel: Channel): ChannelErrorView {
  if (!(err instanceof MetaError)) {
    return { status: 503, code: 'ENQUIRY_CHANNEL_UNAVAILABLE', message: 'Couldn’t reach Meta. Try again in a minute.', reconnect: false }
  }
  const { code, subcode, status } = err
  if (code === 190 || code === 102 || (subcode !== null && RECONNECT_SUBCODES.has(subcode))) {
    return {
      status: 409,
      code: 'ENQUIRY_RECONNECT',
      message: channel === 'instagram'
        ? 'Instagram signed Detlio out. Connect Instagram again.'
        : 'WhatsApp signed Detlio out. Connect WhatsApp again.',
      reconnect: true,
    }
  }
  if (channel === 'instagram' && code === 10 && subcode === 2018278) return windowClosed(channel)
  if (channel === 'instagram' && code === 200) {
    return {
      status: 409,
      code: 'ENQUIRY_IG_MESSAGES_OFF',
      message: 'Instagram is blocking messages from Detlio. In Instagram, open Settings → Messages and story replies → Message controls, and turn on “Allow access to messages”.',
      reconnect: false,
    }
  }
  if (channel === 'instagram' && code === 10) {
    return {
      status: 409,
      code: 'ENQUIRY_IG_NOT_PROFESSIONAL',
      message: 'This Instagram account needs to be a Business or Creator account. Switch it in Instagram, then connect again.',
      reconnect: false,
    }
  }
  if (code === 131047) return windowClosed(channel)
  if (code === 130429 || code === 131056 || code === 4 || code === 613 || code === 80006) {
    return { status: 429, code: 'ENQUIRY_RATE_LIMITED', message: 'Too many messages at once. Wait a minute and send again.', reconnect: false }
  }
  if (code === 131026) {
    return { status: 409, code: 'ENQUIRY_UNDELIVERABLE', message: 'WhatsApp couldn’t deliver it to this number.', reconnect: false }
  }
  if (status === 0 || status >= 500) {
    return { status: 503, code: 'ENQUIRY_CHANNEL_UNAVAILABLE', message: 'Couldn’t reach Meta. Try again in a minute.', reconnect: false }
  }
  return { status: 502, code: 'ENQUIRY_SEND_FAILED', message: 'Meta didn’t take that message. Try again, or reply in the app.', reconnect: false }
}

export function windowClosed(channel: Channel): ChannelErrorView {
  return {
    status: 409,
    code: 'ENQUIRY_WINDOW_CLOSED',
    message: channel === 'instagram'
      ? 'Reply window closed — reply in the Instagram app.'
      : 'Reply window closed — reply in the WhatsApp Business app.',
    reconnect: false,
  }
}

/** The short code a failed send leaves on the message and the connection: Meta's own number when there is one. */
export function metaErrorTag(err: unknown): string {
  if (err instanceof MetaError) return err.code !== null ? `meta_${err.code}${err.subcode ? `_${err.subcode}` : ''}` : `http_${err.status}`
  return 'network'
}

// ─── Where the Instagram connect sends the garage back ─────────────────────

export type ConnectReturn = 'web' | 'app'

/** Codes the connect page shows (`?error=`): the B2 screens turn each into words. */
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

/**
 * Where to send the garage after Instagram's login: the web page, or the
 * app's deep link. A login that worked comes back as `ig=finish&pending=<id>`:
 * nothing is connected until the garage's own signed-in owner posts that id
 * to `/connect/instagram/finish` (a link forwarded to another garage's owner
 * connects nothing).
 */
export function connectReturnUrl(
  target: ConnectReturn,
  vendorSiteUrl: string,
  outcome: { ok: true; pending: string } | { ok: false; error: ConnectError }
): string {
  const query = outcome.ok ? `ig=finish&pending=${encodeURIComponent(outcome.pending)}` : `error=${outcome.error}`
  return target === 'app'
    ? `detliogarages://book/enquiries/connect?${query}`
    : `${vendorSiteUrl}/book/enquiries/connect?${query}`
}

/** Where the WhatsApp connect page (opened from the app) sends the phone back to finish in the app. */
export function whatsAppFinishAppUrl(pending: string): string {
  return `detliogarages://book/enquiries/connect?wa=finish&pending=${encodeURIComponent(pending)}`
}

/** A connect error from Meta's answer during the Instagram login. */
export function connectErrorFor(err: unknown): ConnectError {
  if (err instanceof MetaError) {
    if (err.code === 200) return 'ig_messages_off'
    if (err.code === 10) return 'ig_not_professional'
  }
  return 'ig_failed'
}
