import { createHash } from 'node:crypto'
import type { ChannelName, EnquiryAutomationKey, EnquiryReplyKind } from '../../db/schema.js'
import { AppError } from '../../lib/errors.js'
import { channelError, metaErrorTag, storedBody, type ChannelErrorView } from '../../lib/enquiry-channels.js'
import { logger } from '../../lib/logger.js'
import { MetaError, metaGraph, type WhatsAppTo } from '../../lib/meta-graph.js'
import { graphConfig, unseal } from './enquiry-channels.meta.js'
import {
  channelsRepository as repo,
  type ChannelEnquiryFacts,
  type ConnectionRow,
} from './enquiry-channels.repository.js'

/**
 * One message out on a garage's Instagram or WhatsApp (0089), for a person's
 * reply and the automations alike: the token opened, Meta called, its error
 * turned into Detlio's (an auth error marks the connection
 * needs_reconnect), and the line stored on the thread.
 */

const log = logger.child({ module: 'enquiry-channels' })

export type Outgoing =
  | { as: 'dm'; text: string }
  | { as: 'private_reply'; commentId: string; text: string }
  | { as: 'public_reply'; commentId: string; text: string }
  | { as: 'template'; name: string; language: string; params: string[]; text: string }

/** Meta refused, or couldn't be reached: Detlio's code and words, and the short tag stored. */
export class ChannelSendError extends Error {
  constructor(
    public readonly view: ChannelErrorView,
    public readonly tag: string
  ) {
    super(view.code)
  }

  toAppError() {
    return new AppError(this.view.status, this.view.message, this.view.code)
  }
}

/** Where a WhatsApp message goes: the phone's wa_id when Meta gave it, else the business-scoped user id. */
export function whatsAppTo(facts: Pick<ChannelEnquiryFacts, 'waId' | 'waUserId' | 'phone'>): WhatsAppTo | null {
  if (facts.waId) return { waId: facts.waId }
  if (facts.waUserId) return { userId: facts.waUserId }
  return null
}

/**
 * SHA-256 of the words of a message as stored, spaces folded: an automatic
 * message's claim keeps it, so Instagram's echo of the send (which can come
 * before Detlio records it) is known for what it is.
 */
export function textHash(text: string): string {
  return createHash('sha256').update(storedBody(text).replace(/\s+/g, ' ')).digest('hex')
}

/** A reply claimed this long ago and still pending is taken as failed (the run sending it died). */
export const OUTBOUND_STALE_MS = 5 * 60 * 1000

/** How long after its claim an automatic message's echo is still recognised. */
export const AUTOMATION_ECHO_WINDOW_MS = 10 * 60 * 1000

/** What channelError() reads as "the token is gone": the garage connects again. */
const tokenGone = () => new MetaError('token', 401, 190, null, 'OAuthException')

const replyKindOf = (out: Outgoing): EnquiryReplyKind => out.as

/**
 * Send it. Throws ChannelSendError; the caller decides what a failure
 * leaves behind (a person's reply: nothing; an automation: its claim row).
 */
export async function sendOnChannel(
  connection: ConnectionRow,
  facts: Pick<ChannelEnquiryFacts, 'id' | 'igUserId' | 'waId' | 'waUserId' | 'phone'>,
  out: Outgoing,
  now: Date
): Promise<{ messageId: string | null }> {
  const channel = connection.channel
  const token = unseal(connection.tokenCiphertext, connection.vendorId, channel)
  if (!token || !connection.externalAccountId) {
    await repo.markNeedsReconnect(connection.id, 'token_unreadable', now)
    throw new ChannelSendError(channelError(tokenGone(), channel), 'token_unreadable')
  }
  const config = graphConfig()
  try {
    if (channel === 'instagram') {
      if (out.as === 'public_reply') {
        const reply = await metaGraph.replyToComment(config, token, out.commentId, out.text)
        return { messageId: reply.id }
      }
      if (out.as === 'template') throw new ChannelSendError(channelError(null, channel), 'no_templates_on_instagram')
      const recipient = out.as === 'private_reply' ? { comment_id: out.commentId } : { id: facts.igUserId ?? '' }
      if ('id' in recipient && !recipient.id) throw new ChannelSendError(channelError(null, channel), 'no_contact')
      return await metaGraph.sendInstagram(config, token, connection.externalAccountId, recipient, out.text)
    }
    const to = whatsAppTo(facts)
    if (!to) throw new ChannelSendError(channelError(null, channel), 'no_contact')
    if (out.as === 'template') {
      return await metaGraph.sendWhatsApp(config, token, connection.externalAccountId, to, {
        type: 'template',
        name: out.name,
        language: out.language,
        params: out.params,
      })
    }
    return await metaGraph.sendWhatsApp(config, token, connection.externalAccountId, to, { type: 'text', text: out.text })
  } catch (err) {
    if (err instanceof ChannelSendError) throw err
    const view = channelError(err, channel)
    const tag = metaErrorTag(err)
    if (view.reconnect) await repo.markNeedsReconnect(connection.id, tag, now)
    log.warn({ vendorId: connection.vendorId, enquiryId: facts.id, channel, code: view.code, tag }, 'enquiry_channels:send_failed')
    throw new ChannelSendError(view, tag)
  }
}

/**
 * The sent line on the thread. Its echo (Instagram sends one back for every
 * message) may have been stored first: then that row becomes this one.
 * A person's reply moves the enquiry to replied (first reply kept); an
 * automatic one only moves it up the list.
 */
export async function recordSent(input: {
  connection: ConnectionRow
  enquiryId: string
  out: Outgoing
  messageId: string | null
  sentByUserId: string | null
  automationKey: EnquiryAutomationKey | null
  clientId: string | null
  byPerson: boolean
  now: Date
}): Promise<string | null> {
  const { connection, out, now } = input
  return repo.transaction(async (tx) => {
    await repo.lockEnquiry(tx, input.enquiryId)
    const fields = {
      sentByUserId: input.sentByUserId,
      clientId: input.clientId,
      replyKind: replyKindOf(out),
      automationKey: input.automationKey,
      replyToCommentId: out.as === 'private_reply' || out.as === 'public_reply' ? out.commentId : null,
      kind: input.automationKey ? ('auto' as const) : ('text' as const),
    }
    let id = await repo.addMessage(tx, {
      vendorId: connection.vendorId,
      enquiryId: input.enquiryId,
      direction: 'out',
      channel: connection.channel as ChannelName,
      body: storedBody(out.text),
      externalId: input.messageId,
      status: 'sent',
      at: now,
      ...fields,
    })
    if (!id && input.messageId) id = await repo.adoptEcho(tx, connection.vendorId, input.messageId, fields)
    // A WhatsApp status for it may have come before Meta's answer did.
    if (input.messageId) await repo.applyEarlyStatuses(tx, connection.vendorId, input.messageId)
    if (input.byPerson) await repo.touchOutbound(tx, input.enquiryId, now)
    else await repo.touchLastMessage(tx, input.enquiryId, now)
    return id
  })
}
