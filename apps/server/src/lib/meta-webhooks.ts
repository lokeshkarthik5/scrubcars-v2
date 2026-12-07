/**
 * Meta's webhooks for Enquiries (0089; META-FACTS-DEC-2026.md), read into a
 * few plain events. Pure: no database, no env.
 *
 *   - Every POST is signed: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256 of
 *     the raw body with THAT app's secret (the Instagram app signs
 *     object "instagram", the WhatsApp app "whatsapp_business_account").
 *   - Meta batches (up to 1000 events) and retries for days, so every event
 *     carries Meta's own id (mid, comment id, wamid) to dedupe on.
 *   - Instagram comments come as entry[].changes[] or, in older deliveries,
 *     with field/value straight under the entry: both are read.
 *   - WhatsApp keys a person on the business-scoped `user_id`; the phone
 *     (`wa_id`/`from`) may be missing.
 *
 * Nothing here reads a photo or a voice note: media becomes a short line
 * ("[photo]") and is never downloaded.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

export type MetaObject = 'instagram' | 'whatsapp_business_account'

export const META_OBJECTS: readonly MetaObject[] = ['instagram', 'whatsapp_business_account']

/** Whether the X-Hub-Signature-256 header is this body's, under this secret. */
export function verifyMetaSignature(rawBody: string | Buffer, header: string | null | undefined, secret: string | undefined): boolean {
  if (!secret || typeof header !== 'string') return false
  const match = /^sha256=([0-9a-f]{64})$/i.exec(header.trim())
  if (!match) return false
  const given = Buffer.from(match[1]!.toLowerCase(), 'hex')
  const expected = createHmac('sha256', secret).update(rawBody).digest()
  return given.length === expected.length && timingSafeEqual(given, expected)
}

/** The `object` of a webhook body, when it is one Enquiries takes. */
export function webhookObject(body: unknown): MetaObject | null {
  const object = (body as { object?: unknown } | null)?.object
  return object === 'instagram' || object === 'whatsapp_business_account' ? object : null
}

// ─── The events ──────────────────────────────────────────────────────────────

export interface InstagramMessageEvent {
  kind: 'ig_message'
  /** The garage's Instagram account (the entry's id). */
  accountId: string
  /** The customer (IGSID): the sender, or for an echo the recipient. */
  contactId: string
  mid: string
  text: string
  /** Sent by the garage from the Instagram app (an echo). */
  echo: boolean
  at: Date
}

export interface InstagramCommentEvent {
  kind: 'ig_comment'
  accountId: string
  commentId: string
  fromId: string | null
  fromUsername: string | null
  text: string
  mediaId: string | null
  /** Set when it answers another comment. */
  parentId: string | null
  at: Date
}

export interface WhatsAppMessageEvent {
  kind: 'wa_message'
  wabaId: string
  phoneNumberId: string
  /** Business-scoped user id: the key. */
  userId: string | null
  /** The phone, when Meta gives it. */
  waId: string | null
  name: string | null
  messageId: string
  text: string
  /** Sent by the garage from the WhatsApp Business app (smb_message_echoes). */
  echo: boolean
  at: Date
}

export interface WhatsAppStatusEvent {
  kind: 'wa_status'
  wabaId: string
  phoneNumberId: string
  messageId: string
  status: 'sent' | 'delivered' | 'read' | 'failed'
  errorCode: string | null
  at: Date
}

export interface WhatsAppAccountEvent {
  kind: 'wa_account'
  wabaId: string
  event: string
  reason: string | null
}

export interface WhatsAppTemplateEvent {
  kind: 'wa_template'
  wabaId: string
  name: string
  status: string
  category: string | null
  templateId: string | null
}

export type ChannelEvent =
  | InstagramMessageEvent
  | InstagramCommentEvent
  | WhatsAppMessageEvent
  | WhatsAppStatusEvent
  | WhatsAppAccountEvent
  | WhatsAppTemplateEvent

type Json = Record<string, unknown>
const obj = (value: unknown): Json | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : null
const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const str = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : typeof value === 'number' ? String(value) : null

/** Meta's timestamps: ms (Instagram), seconds as a number or string (WhatsApp). */
function when(value: unknown, fallback: Date): Date {
  const n = typeof value === 'string' ? Number(value) : typeof value === 'number' ? value : NaN
  if (!Number.isFinite(n) || n <= 0) return fallback
  return new Date(n < 1e12 ? n * 1000 : n)
}

/** A message with no text says what it was, in brackets: nothing is downloaded. */
const MEDIA_LINES: Record<string, string> = {
  image: '[photo]',
  photo: '[photo]',
  video: '[video]',
  reel: '[video]',
  ig_reel: '[video]',
  audio: '[voice note]',
  voice: '[voice note]',
  document: '[document]',
  file: '[document]',
  sticker: '[sticker]',
  location: '[location]',
  contacts: '[contact card]',
  share: '[shared post]',
  story_mention: '[story mention]',
}

export function mediaLine(type: string | null | undefined): string {
  return (type && MEDIA_LINES[type]) || '[message]'
}

/** Whether a line is only a media placeholder (the AI has nothing to read in it). */
export function isMediaLine(text: string): boolean {
  return /^\[[a-z ]+\]$/.test(text)
}

function instagramEvents(body: Json, received: Date): ChannelEvent[] {
  const out: ChannelEvent[] = []
  for (const rawEntry of arr(body.entry)) {
    const entry = obj(rawEntry)
    if (!entry) continue
    const accountId = str(entry.id)
    if (!accountId) continue
    for (const rawItem of arr(entry.messaging)) {
      const item = obj(rawItem)
      const message = obj(item?.message)
      if (!item || !message) continue
      // Deletions, reactions, reads and unsupported items carry no message to keep.
      if (message.is_deleted === true || message.is_unsupported === true) continue
      const mid = str(message.mid)
      const sender = str(obj(item.sender)?.id)
      const recipient = str(obj(item.recipient)?.id)
      if (!mid || !sender || !recipient) continue
      const echo = message.is_echo === true
      const attachments = arr(message.attachments).map((a) => str(obj(a)?.type))
      const text = str(message.text)?.trim() || (attachments.length > 0 ? mediaLine(attachments[0]) : null)
      if (!text) continue
      out.push({
        kind: 'ig_message',
        accountId,
        contactId: echo ? recipient : sender,
        mid,
        text,
        echo,
        at: when(item.timestamp, received),
      })
    }
    // Comments: entry.changes[] now, field/value under the entry before.
    const changes = [...arr(entry.changes), ...(entry.field ? [{ field: entry.field, value: entry.value }] : [])]
    for (const rawChange of changes) {
      const change = obj(rawChange)
      if (!change || change.field !== 'comments') continue
      const value = obj(change.value)
      const commentId = str(value?.id)
      const text = str(value?.text)?.trim()
      if (!value || !commentId || !text) continue
      const from = obj(value.from)
      out.push({
        kind: 'ig_comment',
        accountId,
        commentId,
        fromId: str(from?.id),
        fromUsername: str(from?.username),
        text,
        mediaId: str(obj(value.media)?.id),
        parentId: str(value.parent_id),
        at: when(value.timestamp ?? entry.time, received),
      })
    }
  }
  return out
}

/** A WhatsApp message's words: its text, the button or list row picked, or a media line. */
function whatsAppText(message: Json): string | null {
  const type = str(message.type)
  if (type === 'text') return str(obj(message.text)?.body)?.trim() || null
  if (type === 'interactive') {
    const interactive = obj(message.interactive)
    const picked = obj(interactive?.button_reply) ?? obj(interactive?.list_reply)
    return str(picked?.title)?.trim() || '[message]'
  }
  if (type === 'button') return str(obj(message.button)?.text)?.trim() || '[message]'
  // Reactions, edits and revokes change an earlier line rather than add one.
  if (type === 'reaction' || type === 'edit' || type === 'revoke' || type === 'system' || type === 'ephemeral') return null
  const caption = str(obj(message[type ?? ''])?.caption)?.trim()
  return caption ? `${mediaLine(type)} ${caption}` : mediaLine(type)
}

const STATUSES = new Set(['sent', 'delivered', 'read', 'failed'])

function whatsAppEvents(body: Json, received: Date): ChannelEvent[] {
  const out: ChannelEvent[] = []
  for (const rawEntry of arr(body.entry)) {
    const entry = obj(rawEntry)
    const wabaId = str(entry?.id)
    if (!entry || !wabaId) continue
    for (const rawChange of arr(entry.changes)) {
      const change = obj(rawChange)
      const value = obj(change?.value)
      if (!change || !value) continue
      const field = str(change.field)
      if (field === 'account_update') {
        const event = str(value.event)
        if (event) {
          out.push({
            kind: 'wa_account',
            wabaId,
            event,
            reason: str(obj(value.disconnection_info)?.reason),
          })
        }
        continue
      }
      if (field === 'message_template_status_update') {
        const name = str(value.message_template_name)
        const event = str(value.event)
        if (name && event) {
          out.push({
            kind: 'wa_template',
            wabaId,
            name,
            status: event,
            category: str(value.message_template_category),
            templateId: str(value.message_template_id),
          })
        }
        continue
      }
      if (field !== 'messages' && field !== 'smb_message_echoes') continue
      const phoneNumberId = str(obj(value.metadata)?.phone_number_id)
      if (!phoneNumberId) continue
      const contacts = arr(value.contacts).map(obj).filter((c): c is Json => c !== null)
      const contactFor = (userId: string | null, waId: string | null) =>
        contacts.find((c) => (userId && str(c.user_id) === userId) || (waId && str(c.wa_id) === waId)) ??
        (contacts.length === 1 ? contacts[0] : undefined)

      if (field === 'messages') {
        for (const rawMessage of arr(value.messages)) {
          const message = obj(rawMessage)
          const messageId = str(message?.id)
          if (!message || !messageId) continue
          const text = whatsAppText(message)
          if (!text) continue
          let userId = str(message.from_user_id)
          let waId = str(message.from)
          const contact = contactFor(userId, waId)
          userId ??= str(contact?.user_id)
          waId ??= str(contact?.wa_id)
          if (!userId && !waId) continue
          out.push({
            kind: 'wa_message',
            wabaId,
            phoneNumberId,
            userId,
            waId,
            name: str(obj(contact?.profile)?.name),
            messageId,
            text,
            echo: false,
            at: when(message.timestamp, received),
          })
        }
        for (const rawStatus of arr(value.statuses)) {
          const status = obj(rawStatus)
          const messageId = str(status?.id)
          const state = str(status?.status)
          if (!status || !messageId || !state || !STATUSES.has(state)) continue
          const error = obj(arr(status.errors)[0])
          out.push({
            kind: 'wa_status',
            wabaId,
            phoneNumberId,
            messageId,
            status: state as WhatsAppStatusEvent['status'],
            errorCode: str(error?.code),
            at: when(status.timestamp, received),
          })
        }
      } else {
        for (const rawEcho of arr(value.message_echoes)) {
          const echo = obj(rawEcho)
          const messageId = str(echo?.id)
          if (!echo || !messageId) continue
          const text = whatsAppText(echo)
          if (!text) continue
          let userId = str(echo.to_user_id)
          let waId = str(echo.to)
          const contact = contactFor(userId, waId)
          userId ??= str(contact?.user_id)
          waId ??= str(contact?.wa_id)
          if (!userId && !waId) continue
          out.push({
            kind: 'wa_message',
            wabaId,
            phoneNumberId,
            userId,
            waId,
            name: str(obj(contact?.profile)?.name),
            messageId,
            text,
            echo: true,
            at: when(echo.timestamp, received),
          })
        }
      }
    }
  }
  return out
}

/** Every event in one webhook body, in order. Unknown shapes are skipped, never thrown on. */
export function channelEvents(body: unknown, received: Date = new Date()): ChannelEvent[] {
  const json = obj(body)
  if (!json) return []
  const object = webhookObject(json)
  if (object === 'instagram') return instagramEvents(json, received)
  if (object === 'whatsapp_business_account') return whatsAppEvents(json, received)
  return []
}

// ─── signed_request (deauthorize and data deletion) ─────────────────────────

/**
 * Meta's `signed_request`: "<signature>.<payload>", both base64url; the
 * signature is HMAC-SHA256 of the payload part with the app's secret.
 * Answers the payload (with its `user_id`) or null.
 */
export function parseSignedRequest(
  signedRequest: string | null | undefined,
  secret: string | undefined
): { userId: string; issuedAt: number | null } | null {
  if (!secret || typeof signedRequest !== 'string' || signedRequest.length > 4000) return null
  const parts = signedRequest.split('.')
  if (parts.length !== 2 || !parts.every((p) => /^[A-Za-z0-9_-]+={0,2}$/.test(p))) return null
  const [signature, payload] = parts as [string, string]
  const given = Buffer.from(signature, 'base64url')
  const expected = createHmac('sha256', secret).update(payload).digest()
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  let data: Json | null
  try {
    data = obj(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')))
  } catch {
    return null
  }
  const algorithm = str(data?.algorithm)
  const userId = str(data?.user_id)
  if (!data || (algorithm && algorithm.toUpperCase() !== 'HMAC-SHA256') || !userId) return null
  return { userId, issuedAt: typeof data.issued_at === 'number' ? data.issued_at : null }
}

/** Build a signed_request (the unit tests; the E2E helper, support/meta.ts, has its own). */
export function makeSignedRequest(payload: Record<string, unknown>, secret: string): string {
  const body = Buffer.from(JSON.stringify({ algorithm: 'HMAC-SHA256', ...payload })).toString('base64url')
  const signature = createHmac('sha256', secret).update(body).digest('base64url')
  return `${signature}.${body}`
}
