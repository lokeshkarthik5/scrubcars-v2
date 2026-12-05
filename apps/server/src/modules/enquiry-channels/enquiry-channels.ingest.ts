import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { ChannelName, ChannelTemplateState } from '../../db/schema.js'
import { textClientFor, type TextClient } from '../../lib/ai.js'
import { runInBackground } from '../../lib/background.js'
import { env } from '../../lib/env.js'
import { fakeEnquiryAi, fieldsToFill, readEnquiry, redact } from '../../lib/enquiry-ai.js'
import { contactNameFrom, handleFrom, phoneFromWaId, storedBody } from '../../lib/enquiry-channels.js'
import { AppError } from '../../lib/errors.js'
import { logger } from '../../lib/logger.js'
import { metaGraph } from '../../lib/meta-graph.js'
import {
  channelEvents,
  isMediaLine,
  parseSignedRequest,
  verifyMetaSignature,
  webhookObject,
  type ChannelEvent,
} from '../../lib/meta-webhooks.js'
import { garageEnquiryMessage } from '../../lib/push-messages.js'
import { pushService } from '../push/push.service.js'
import { automationsEngine } from './enquiry-channels.automations.js'
import { appSecretFor, graphConfig, unseal } from './enquiry-channels.meta.js'
import { channelsRepository as repo, type ConnectionRow, type GarageFacts } from './enquiry-channels.repository.js'

/**
 * Meta's webhooks for Enquiries (0089): verified, stored, answered 200 at
 * once, then read in the background (and by the ops sweep, for anything a
 * run didn't finish). Each event lands on the garage whose connected
 * account it names, on the contact's open enquiry or a new one. Meta's own
 * ids make a delivery twice harmless (the unique message id).
 *
 * Logs carry ids and counts only: never a message, name, phone or IGSID.
 */

const log = logger.child({ module: 'enquiry-channels' })

/** A burst of messages is one push: none while the previous message is this fresh. */
const PUSH_QUIET_MS = 5 * 60 * 1000

let aiClient: TextClient | null | undefined

/** The AI that reads messages: AI_FAKE's fixed rules in E2E, OpenAI with a key, none without. */
export function enquiryAiClient(): TextClient | null {
  if (aiClient === undefined) {
    aiClient = env.aiFake ? fakeEnquiryAi() : textClientFor({ apiKey: env.openaiApiKey, model: env.aiTextModel, fake: false })
  }
  return aiClient
}

/** For tests. */
export function setEnquiryAiClient(client: TextClient | null | undefined) {
  aiClient = client
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

type ContactKeys = { igUserId?: string | null; waUserId?: string | null; waId?: string | null; phone?: string | null }

/** Which live connection an event is for, at a garage that has Enquiries on. */
async function liveConnection(channel: ChannelName, accountId: string): Promise<{ connection: ConnectionRow; garage: GarageFacts } | null> {
  const connection = await repo.connectionByAccount(channel, accountId)
  if (!connection || (connection.status !== 'connected' && connection.status !== 'needs_reconnect')) return null
  const garage = await repo.garage(connection.vendorId)
  if (!garage || garage.deleted || !garage.enquiriesEnabled) return null
  return { connection, garage }
}

async function inbound(
  channel: ChannelName,
  live: { connection: ConnectionRow; garage: GarageFacts },
  keys: ContactKeys,
  message: {
    externalId: string
    text: string
    kind: 'text' | 'media' | 'comment'
    commentId?: string | null
    mediaId?: string | null
    name?: string | null
    handle?: string | null
    at: Date
  }
) {
  const { connection, garage } = live
  const vendorId = connection.vendorId
  const contactKey = keys.igUserId ?? keys.waUserId ?? keys.waId
  if (!contactKey) return
  const contactName = contactNameFrom(message.name)
  const handle = handleFrom(message.handle)
  const result = await repo.transaction(async (tx) => {
    // Lock order: contact, then enquiry (nothing else takes the contact's).
    await repo.lockContact(tx, vendorId, channel, contactKey)
    const open = await repo.openEnquiryFor(tx, vendorId, channel, keys)
    let enquiryId: string
    if (open) {
      enquiryId = open.id
      await repo.lockEnquiry(tx, enquiryId)
    } else {
      enquiryId = await repo.createEnquiry(tx, {
        vendorId,
        source: channel === 'whatsapp' ? 'whatsapp' : message.kind === 'comment' ? 'instagram_comment' : 'instagram_dm',
        contactName,
        handle,
        phone: keys.phone ?? null,
        igUserId: keys.igUserId ?? null,
        waUserId: keys.waUserId ?? null,
        waId: keys.waId ?? null,
        at: message.at,
        startedByGarage: false,
      })
    }
    const messageId = await repo.addMessage(tx, {
      vendorId,
      enquiryId,
      direction: 'in',
      channel,
      kind: message.kind,
      body: storedBody(message.text) || '[message]',
      externalId: message.externalId,
      status: 'received',
      commentId: message.commentId ?? null,
      mediaId: message.mediaId ?? null,
      at: message.at,
    })
    if (!messageId) return null
    await repo.touchInbound(tx, enquiryId, message.at, {
      contactName,
      handle,
      phone: keys.phone ?? null,
      waId: keys.waId ?? null,
      waUserId: keys.waUserId ?? null,
    })
    return { enquiryId, isNew: !open, previousInboundAt: open?.lastInboundAt ?? null }
  })
  if (!result) return
  log.info({ vendorId, enquiryId: result.enquiryId, channel, kind: message.kind, isNew: result.isNew }, 'enquiry_channels:inbound')

  // A new Instagram contact's name and username, best effort.
  if (result.isNew && channel === 'instagram' && keys.igUserId && !handle) {
    const token = unseal(connection.tokenCiphertext, vendorId, 'instagram')
    if (token) {
      await metaGraph
        .instagramProfile(graphConfig(), token, keys.igUserId)
        .then((profile) =>
          repo.setProfile(result.enquiryId, { contactName: contactNameFrom(profile.name), handle: handleFrom(profile.username) })
        )
        .catch(() => undefined)
    }
  }

  // The garage hears of it: once for a burst, never who or what.
  if (
    result.isNew ||
    !result.previousInboundAt ||
    message.at.getTime() - result.previousInboundAt.getTime() > PUSH_QUIET_MS
  ) {
    pushService.notify({ audience: 'garage', vendorId }, garageEnquiryMessage(result.enquiryId, channel, result.isNew))
  }

  if (message.kind !== 'media' && garage.aiEnabled) await readWithAi(vendorId, result.enquiryId)

  await automationsEngine.onInbound({
    connection,
    garageName: garage.businessName,
    enquiryId: result.enquiryId,
    kind: message.kind === 'comment' ? 'comment' : 'message',
    commentId: message.commentId ?? null,
    text: message.text,
  })
}

/**
 * The AI reads the customer's lines (contact details and names taken out)
 * into car / service / wanted / area / intent, kept in ai_fields; it fills
 * car, service and wanted only where nobody has typed over them.
 */
async function readWithAi(vendorId: string, enquiryId: string) {
  const client = enquiryAiClient()
  if (!client) return
  try {
    const facts = await repo.facts(vendorId, enquiryId)
    if (!facts) return
    const thread = await repo.thread(vendorId, enquiryId, 12)
    const team = await repo.teamNames(vendorId)
    const names = [facts.contactName, facts.handle, ...team]
    const lines = thread
      .filter((line) => line.direction === 'in' && !isMediaLine(line.body))
      .map((line) => redact(line.body, names))
    if (lines.length === 0) return
    const services = (await repo.services(vendorId)).map((service) => service.name)
    const reading = await readEnquiry(client, { lines, services })
    if (!reading) return
    const fill = fieldsToFill(reading, { car: facts.car, service: facts.service, wanted: facts.wanted }, facts.aiFields)
    await repo.setAiFields(
      enquiryId,
      { ...reading, readAt: new Date().toISOString() },
      fill
    )
  } catch (err) {
    // OpenAI down or a bad answer: the enquiry is there without it.
    log.warn({ err, enquiryId }, 'enquiry_channels:ai_read_failed')
  }
}

/** The garage wrote from its own Instagram or WhatsApp Business app: the thread shows it, and it counts as replied. */
async function echo(
  channel: ChannelName,
  connection: ConnectionRow,
  keys: ContactKeys,
  message: { externalId: string; text: string; kind: 'text' | 'media'; at: Date }
) {
  const vendorId = connection.vendorId
  await repo.transaction(async (tx) => {
    const found = await repo.openEnquiryFor(tx, vendorId, channel, keys)
    // A conversation the garage started itself isn't an enquiry.
    if (!found) return
    await repo.lockEnquiry(tx, found.id)
    const id = await repo.addMessage(tx, {
      vendorId,
      enquiryId: found.id,
      direction: 'out',
      channel,
      kind: message.kind,
      body: storedBody(message.text) || '[message]',
      externalId: message.externalId,
      status: 'sent',
      replyKind: channel === 'instagram' ? 'dm' : null,
      at: message.at,
    })
    if (id) await repo.touchOutbound(tx, found.id, message.at)
  })
}

async function handle(event: ChannelEvent) {
  switch (event.kind) {
    case 'ig_message': {
      const live = await liveConnection('instagram', event.accountId)
      if (!live) return
      await repo.touchEvent(live.connection.id, event.at)
      const kind = isMediaLine(event.text) ? 'media' : 'text'
      if (event.echo) {
        await echo('instagram', live.connection, { igUserId: event.contactId }, { externalId: event.mid, text: event.text, kind, at: event.at })
        return
      }
      await inbound('instagram', live, { igUserId: event.contactId }, { externalId: event.mid, text: event.text, kind, at: event.at })
      return
    }
    case 'ig_comment': {
      const live = await liveConnection('instagram', event.accountId)
      if (!live || !event.fromId) return
      // The garage's own comments (its replies under its posts) aren't enquiries.
      const own =
        event.fromId === event.accountId ||
        (event.fromUsername !== null &&
          live.connection.igUsername !== null &&
          event.fromUsername.toLowerCase() === live.connection.igUsername.toLowerCase())
      if (own) return
      await repo.touchEvent(live.connection.id, event.at)
      await inbound(
        'instagram',
        live,
        { igUserId: event.fromId },
        {
          externalId: event.commentId,
          text: event.text,
          kind: 'comment',
          commentId: event.commentId,
          mediaId: event.mediaId,
          handle: event.fromUsername,
          at: event.at,
        }
      )
      return
    }
    case 'wa_message': {
      const live = await liveConnection('whatsapp', event.phoneNumberId)
      if (!live) return
      await repo.touchEvent(live.connection.id, event.at)
      const keys = { waUserId: event.userId, waId: event.waId, phone: phoneFromWaId(event.waId) }
      const kind = isMediaLine(event.text) ? 'media' : 'text'
      if (event.echo) {
        await echo('whatsapp', live.connection, keys, { externalId: event.messageId, text: event.text, kind, at: event.at })
        return
      }
      await inbound('whatsapp', live, keys, {
        externalId: event.messageId,
        text: event.text,
        kind,
        name: event.name,
        at: event.at,
      })
      return
    }
    case 'wa_status': {
      const connection = await repo.connectionByAccount('whatsapp', event.phoneNumberId)
      if (!connection) return
      await repo.updateDelivery(connection.vendorId, event.messageId, event.status, event.errorCode, event.at)
      return
    }
    case 'wa_account': {
      const now = new Date()
      for (const connection of await repo.connectionsByWaba(event.wabaId)) {
        if (event.event === 'PARTNER_REMOVED' || event.event === 'ACCOUNT_OFFBOARDED') {
          await repo.disconnect(connection.id, now, { errorCode: event.event.toLowerCase() })
          log.warn({ vendorId: connection.vendorId, event: event.event }, 'enquiry_channels:whatsapp_removed')
        }
      }
      return
    }
    case 'wa_template': {
      const now = new Date()
      for (const connection of await repo.connectionsByWaba(event.wabaId)) {
        const templates: Record<string, ChannelTemplateState> = { ...(connection.templates ?? {}) }
        if (!templates[event.name]) continue
        templates[event.name] = {
          id: event.templateId ?? templates[event.name]!.id,
          status: event.status,
          category: event.category ?? templates[event.name]!.category,
          checkedAt: now.toISOString(),
        }
        await repo.updateConnection(connection.id, { templates }, now)
      }
      return
    }
  }
}

export const ingestService = {
  /** Meta's subscription check: the verify token, then the challenge back. */
  verifySubscription(query: { mode?: string; token?: string; challenge?: string }): string {
    const expected = env.metaWebhookVerifyToken
    if (!expected || query.mode !== 'subscribe' || !query.token || !query.challenge || !safeEqual(query.token, expected)) {
      throw new AppError(403, 'Forbidden', 'META_WEBHOOK_VERIFY_FAILED')
    }
    return query.challenge
  },

  /**
   * A webhook POST: the signature checked against the app that owns the
   * object (Instagram's app secret for "instagram", WhatsApp's for
   * "whatsapp_business_account"), stored, and read after the response.
   */
  async receive(rawBody: string, signature: string | undefined, now = new Date()) {
    let body: unknown
    try {
      body = JSON.parse(rawBody)
    } catch {
      throw new AppError(400, 'Bad payload', 'META_WEBHOOK_BAD_PAYLOAD')
    }
    const object = webhookObject(body)
    if (!object) throw new AppError(400, 'Unknown object', 'META_WEBHOOK_UNKNOWN_OBJECT')
    const secret = appSecretFor(object === 'instagram' ? 'instagram' : 'whatsapp')
    if (!secret) throw new AppError(404, 'Not found', 'NOT_FOUND')
    if (!verifyMetaSignature(rawBody, signature, secret)) {
      log.warn({ object }, 'enquiry_channels:webhook_bad_signature')
      throw new AppError(401, 'Bad signature', 'META_WEBHOOK_SIGNATURE')
    }
    const id = await repo.storeEvent(object, body, now)
    runInBackground('meta_webhook', () => ingestService.processEvent(id))
    return { received: true }
  },

  /** Read one stored event (claimed first, so a retry and the sweep never both do). */
  async processEvent(id: string | null, now = new Date()): Promise<'done' | 'failed' | 'none'> {
    const claimed = await repo.claimEvent(id, now)
    if (!claimed) return 'none'
    const events = channelEvents(claimed.payload, claimed.receivedAt)
    try {
      for (const event of events) await handle(event)
      await repo.finishEvent(claimed.id, new Date(), null)
      return 'done'
    } catch (err) {
      log.error({ err, eventId: claimed.id, attempts: claimed.attempts }, 'enquiry_channels:webhook_failed')
      await repo.finishEvent(claimed.id, new Date(), err instanceof Error ? err.name.slice(0, 60) : 'error')
      return 'failed'
    }
  },

  // ─── Meta's callbacks: an app removed, a person's data deleted ─────────────

  /**
   * Deauthorize: the person removed Detlio's app from their account. Every
   * connection they made is disconnected (token gone); messages stay.
   */
  async deauthorize(app: ChannelName, signedRequest: string | undefined, now = new Date()) {
    const parsed = parseSignedRequest(signedRequest, appSecretFor(app))
    if (!parsed) throw new AppError(400, 'Bad signed request', 'META_SIGNED_REQUEST_INVALID')
    let count = 0
    for (const connection of await repo.connectionsByMetaUser(app, parsed.userId)) {
      if (connection.status === 'disconnected') continue
      await repo.disconnect(connection.id, now, { errorCode: 'deauthorized' })
      count += 1
    }
    log.info({ app, connections: count }, 'enquiry_channels:deauthorized')
    return { success: true }
  },

  /**
   * Data deletion: the person asked Meta for their data to be deleted. Each
   * connection they made is disconnected and wiped, with every Instagram or
   * WhatsApp message on that garage (lib note in the repository). Answers
   * Meta's {url, confirmation_code}; the URL shows the request's status.
   */
  async deleteData(app: ChannelName, signedRequest: string | undefined, statusBase: string, now = new Date()) {
    const parsed = parseSignedRequest(signedRequest, appSecretFor(app))
    if (!parsed) throw new AppError(400, 'Bad signed request', 'META_SIGNED_REQUEST_INVALID')
    let connections = 0
    let messages = 0
    for (const connection of await repo.connectionsByMetaUser(app, parsed.userId)) {
      messages += await repo.deleteChannelData(connection, now)
      connections += 1
    }
    const code = randomBytes(10).toString('hex')
    await repo.recordDeletion({
      code,
      app,
      userHash: createHash('sha256').update(`${app}:${parsed.userId}`).digest('hex'),
      connections,
      messages,
      now,
    })
    log.info({ app, connections, messages }, 'enquiry_channels:data_deleted')
    return { url: `${statusBase}/${code}`, confirmation_code: code }
  },

  async deletionStatus(code: string) {
    const row = /^[a-f0-9]{20}$/.test(code) ? await repo.deletion(code) : null
    if (!row) throw new AppError(404, 'Not found', 'NOT_FOUND')
    return {
      confirmationCode: code,
      status: row.completedAt ? 'complete' : 'pending',
      requestedAt: row.requestedAt.toISOString(),
      completedAt: row.completedAt?.toISOString() ?? null,
    }
  },
}
