import type { ChannelName } from '../../db/schema.js'
import { isInstagramConfigured, isWhatsAppConfigured } from '../../lib/env.js'
import {
  channelOfSource,
  commentReplyOpen,
  replyWindow,
  type ChannelErrorView,
  windowClosed,
} from '../../lib/enquiry-channels.js'
import type { EnquirySource } from '../../lib/enquiries.js'
import { channelsRepository as repo, type ConnectionRow } from './enquiry-channels.repository.js'

/**
 * How a reply to an enquiry from Instagram or WhatsApp can go now (0089):
 *
 *   dm             a DM / WhatsApp text, inside 24 hours of their last message
 *   private_reply  Instagram only: one DM answering a comment, within 7 days
 *   null           neither: reply in the Instagram or WhatsApp app
 *
 * Read by the enquiry screen (`channel` on the detail) and by the reply
 * itself, so both say the same.
 */

export type ReplyPlan =
  | { as: 'dm'; closesAt: Date }
  | { as: 'private_reply'; commentId: string; closesAt: Date }
  | { as: null; refusal: ChannelErrorView }

export interface ChannelFacts {
  vendorId: string
  id: string
  source: EnquirySource
  igUserId?: string | null
  waUserId?: string | null
  waId?: string | null
}

/** The channel a reply goes on, when the enquiry has Meta's contact id. */
export function replyChannel(facts: ChannelFacts): ChannelName | null {
  const channel = channelOfSource(facts.source)
  if (channel === 'instagram' && facts.igUserId) return 'instagram'
  if (channel === 'whatsapp' && (facts.waUserId || facts.waId)) return 'whatsapp'
  return null
}

export async function replyPlan(facts: ChannelFacts, channel: ChannelName, now: Date): Promise<ReplyPlan> {
  const window = replyWindow(await repo.lastInboundMessage(facts.vendorId, facts.id), now)
  if (window.open && window.closesAt) return { as: 'dm', closesAt: window.closesAt }
  if (channel === 'instagram') {
    const comment = (await repo.comments(facts.vendorId, facts.id)).find(
      (c) => !c.privateReplied && commentReplyOpen(c.at, now)
    )
    if (comment) {
      return {
        as: 'private_reply',
        commentId: comment.commentId,
        closesAt: new Date(comment.at.getTime() + 7 * 24 * 60 * 60 * 1000),
      }
    }
  }
  return { as: null, refusal: windowClosed(channel) }
}

/** Whether a connection can send now. */
export function connectionLive(connection: ConnectionRow | null): connection is ConnectionRow {
  return connection !== null && connection.status === 'connected'
}

/**
 * The `channel` block on an enquiry's detail: the channel, whether it is
 * connected, and how (and until when) a reply can go. Null for an enquiry
 * typed in by hand.
 */
export async function channelBlock(facts: ChannelFacts, now: Date) {
  const channel = replyChannel(facts)
  if (!channel) return null
  const configured = channel === 'instagram' ? isInstagramConfigured() : isWhatsAppConfigured()
  const connection = await repo.connection(facts.vendorId, channel)
  const status = !configured ? 'unavailable' : (connection?.status ?? 'disconnected')
  const plan = await replyPlan(facts, channel, now)
  const canReply = status === 'connected' && plan.as !== null
  return {
    name: channel,
    connection: status,
    canReply,
    replyAs: plan.as,
    closesAt: plan.as ? plan.closesAt.toISOString() : null,
    // What to tell the garage when it can't reply here.
    reason: canReply
      ? null
      : status === 'needs_reconnect'
        ? 'ENQUIRY_RECONNECT'
        : status !== 'connected'
          ? 'ENQUIRY_NOT_CONNECTED'
          : 'ENQUIRY_WINDOW_CLOSED',
    // A comment enquiry can also get a public reply under the comment.
    canReplyPublicly: channel === 'instagram' && status === 'connected' && facts.source === 'instagram_comment',
  }
}
