import type { ChannelName, EnquiryAutomationKey } from '../../db/schema.js'
import { env } from '../../lib/env.js'
import {
  AUTOMATION_DEFAULTS,
  AUTOMATION_KEYS,
  AUTOMATION_LIMITS,
  AUTOMATION_SWEEP,
  TEMPLATE_LANGUAGE,
  WHATSAPP_TEMPLATES,
  asksPrice,
  bookedWords,
  capAllows,
  couldNotSendLine,
  firstNameOf,
  nextOpening,
  openAt,
  openingWords,
  renderAutomation,
  reminderDay,
  type AutomationKey,
  type AutomationValues,
  type WhatsAppTemplateName,
} from '../../lib/enquiry-automations.js'
import { CHANNEL_LIMITS, replyTextProblem } from '../../lib/enquiry-channels.js'
import { addDays, istDateKey, istMidnight } from '../../lib/ist.js'
import { logger } from '../../lib/logger.js'
import { garageEnquiryNudge } from '../../lib/push-messages.js'
import { pushService } from '../push/push.service.js'
import {
  channelsRepository as repo,
  type AutomationRow,
  type ChannelEnquiryFacts,
  type ConnectionRow,
} from './enquiry-channels.repository.js'
import { errInfo } from './enquiry-channels.meta.js'
import { ChannelSendError, recordSent, sendOnChannel, textHash, type Outgoing } from './enquiry-channels.send.js'
import { replyChannel, replyPlan } from './enquiry-channels.view.js'

/**
 * Enquiries' automatic replies (0089), sent from the garage's own Instagram
 * or WhatsApp in the garage's own words (lib/enquiry-automations.ts has the
 * rules and defaults). Every send is claimed first
 * (garage_enquiry_automation_sends, unique per enquiry + rule + ref), then
 * capped, then sent; nothing goes while the connection needs reconnecting.
 *
 *   closed_hours          a message outside opening hours (once per 12 h)
 *   price_comment         a "price?" comment: a private-reply DM, and
 *                         optionally a short public reply under it
 *   booking_confirmation  "Book it" or a pay-link booking: in-window text,
 *                         else the WhatsApp template, else a system line
 *   day_before_reminder   the evening before (IST): in-window text, else the
 *                         WhatsApp template
 *   thanks                2 h after the job is marked done, in-window only
 *   follow_up_nudge       a push to the garage (not a message) when a
 *                         customer has waited 20 h and the window still open
 */

const log = logger.child({ module: 'enquiry-automations' })

export interface RuleNow {
  key: AutomationKey
  enabled: boolean
  text: string | null
  settings: Record<string, unknown>
}

/** The garage's rules: what it saved, the defaults for the rest. */
export function mergeRules(rows: AutomationRow[]): Record<AutomationKey, RuleNow> {
  const out = {} as Record<AutomationKey, RuleNow>
  for (const key of AUTOMATION_KEYS) {
    const saved = rows.find((row) => row.key === key)
    const fallback = AUTOMATION_DEFAULTS[key]
    out[key] = {
      key,
      enabled: saved ? saved.enabled : fallback.enabled,
      text: saved?.text ?? fallback.text,
      settings: { ...fallback.settings, ...(saved?.settings ?? {}) },
    }
  }
  return out
}

export async function rulesFor(vendorId: string) {
  return mergeRules(await repo.automations(vendorId))
}

/** Whether automatic messages may run for this garage now: the server's switches and its pilot switch. */
export async function automationsOn(vendorId: string): Promise<boolean> {
  if (!env.garageBook || !env.enquiries) return false
  const garage = await repo.garage(vendorId)
  return Boolean(garage && !garage.deleted && garage.enquiriesEnabled)
}

/** The garage's public page: {link}. */
export function garageLink(vendorId: string): string {
  return `${env.garageBookSiteUrl}/garage/${vendorId}`
}

function valuesFor(facts: Pick<ChannelEnquiryFacts, 'contactName' | 'vendorId'>, garage: string, extra: AutomationValues = {}) {
  return {
    name: firstNameOf(facts.contactName),
    garage,
    link: garageLink(facts.vendorId),
    ...extra,
  }
}

type Outcome = 'sent' | 'claimed_before' | 'skipped' | 'failed'

/** A system line on the thread (never a name): why an automatic message didn't go. */
async function note(vendorId: string, enquiryId: string, body: string, now: Date) {
  await repo.transaction(async (tx) => {
    await repo.lockEnquiry(tx, enquiryId)
    await repo.addMessage(tx, {
      vendorId,
      enquiryId,
      direction: 'out',
      channel: 'note',
      kind: 'system',
      body,
      status: 'sent',
      at: now,
    })
  })
}

/**
 * One automatic message: claimed, checked, sent, recorded. `capped` false
 * for the second half of one action (the public reply after the private
 * one). `noteOnFail` puts a system line on the thread when it can't go.
 */
async function deliver(input: {
  key: EnquiryAutomationKey
  ref: string
  connection: ConnectionRow
  facts: ChannelEnquiryFacts
  out: Outgoing
  now: Date
  capped?: boolean
  noteOnFail?: boolean
}): Promise<Outcome> {
  const { key, connection, facts, out, now } = input
  const skip = async (errorCode: string): Promise<Outcome> => {
    const claim = await repo.claimSend(facts.vendorId, facts.id, key, input.ref, now, { status: 'skipped', errorCode })
    return claim ? 'skipped' : 'claimed_before'
  }
  if (connection.status !== 'connected') {
    const outcome = await skip('reconnect')
    if (outcome === 'skipped' && input.noteOnFail) await note(facts.vendorId, facts.id, couldNotSendLine(key, 'reconnect'), now)
    return outcome
  }
  const tooLong =
    out.as === 'public_reply'
      ? [...out.text].length > CHANNEL_LIMITS.publicReplyChars
      : replyTextProblem(connection.channel, out.text) !== null
  if (tooLong) return skip('too_long')
  // The cap's check and the claim are one step, per enquiry: two runs at
  // once (a burst of webhooks, the sweep) can't both pass the cap. A claim
  // not yet finished counts as a send.
  const claimed = await repo.transaction(async (tx) => {
    await repo.lockAutomations(tx, facts.id)
    const capped = input.capped !== false && !capAllows(key, now, await repo.lastSends(facts.id, key, tx))
    const id = await repo.claimSend(
      facts.vendorId,
      facts.id,
      key,
      input.ref,
      now,
      capped ? { status: 'skipped', errorCode: 'cap' } : { textHash: textHash(out.text) },
      tx
    )
    return { id, capped }
  })
  if (!claimed.id) return 'claimed_before'
  if (claimed.capped) return 'skipped'
  const claim = claimed.id
  try {
    const sent = await sendOnChannel(connection, facts, out, now)
    const messageId = await recordSent({
      connection,
      enquiryId: facts.id,
      out,
      messageId: sent.messageId,
      sentByUserId: null,
      automationKey: key,
      clientId: null,
      byPerson: false,
      now,
    })
    await repo.finishSend(claim, 'sent', now, { messageId })
    log.info({ vendorId: facts.vendorId, enquiryId: facts.id, key, as: out.as }, 'enquiry_automation:sent')
    return 'sent'
  } catch (err) {
    const tag = err instanceof ChannelSendError ? err.tag : 'error'
    await repo.finishSend(claim, 'failed', now, { errorCode: tag.slice(0, 60) })
    if (!(err instanceof ChannelSendError)) log.error({ ...errInfo(err), enquiryId: facts.id, key }, 'enquiry_automation:failed')
    if (input.noteOnFail) {
      const reason =
        err instanceof ChannelSendError
          ? err.view.code === 'ENQUIRY_WINDOW_CLOSED'
            ? 'window'
            : err.view.reconnect
              ? 'reconnect'
              : 'error'
          : 'error'
      await note(facts.vendorId, facts.id, couldNotSendLine(key, reason), now)
    }
    return 'failed'
  }
}

/** The WhatsApp template's body with its values in: what the thread shows was sent. */
function templateText(name: WhatsAppTemplateName, params: string[]): string {
  return WHATSAPP_TEMPLATES[name].body.replace(/\{\{(\d)\}\}/g, (_all, n: string) => params[Number(n) - 1] ?? '')
}

function templateApproved(connection: ConnectionRow, name: WhatsAppTemplateName): boolean {
  return connection.channel === 'whatsapp' && connection.templates?.[name]?.status === 'APPROVED'
}

/**
 * A message about a booking, the way it can go now: inside the window as
 * the garage's text (or a private reply to a recent comment), else on
 * WhatsApp the approved template, else not at all (null, with the reason).
 */
async function bookingMessage(
  facts: ChannelEnquiryFacts,
  channel: ChannelName,
  connection: ConnectionRow,
  text: string,
  template: { name: WhatsAppTemplateName; params: string[] },
  now: Date
): Promise<Outgoing | 'window' | 'template'> {
  const plan = await replyPlan(facts, channel, now)
  if (plan.as === 'dm') return { as: 'dm', text }
  if (plan.as === 'private_reply') return { as: 'private_reply', commentId: plan.commentId, text }
  if (channel !== 'whatsapp') return 'window'
  if (!templateApproved(connection, template.name)) return 'template'
  return {
    as: 'template',
    name: template.name,
    language: TEMPLATE_LANGUAGE,
    params: template.params,
    text: templateText(template.name, template.params),
  }
}

export const automationsEngine = {
  /**
   * After a new message or comment from a customer: the closed-hours reply
   * (a message, outside opening hours) or the price DM (a comment asking
   * the price). Never throws: an automation never fails the ingest.
   */
  async onInbound(
    input: {
      connection: ConnectionRow
      garageName: string
      enquiryId: string
      kind: 'message' | 'comment'
      commentId: string | null
      text: string
    },
    now = new Date()
  ) {
    try {
      const { connection } = input
      if (connection.status !== 'connected') return
      if (!(await automationsOn(connection.vendorId))) return
      const facts = await repo.facts(connection.vendorId, input.enquiryId)
      if (!facts) return
      const rules = await rulesFor(connection.vendorId)

      if (input.kind === 'comment' && input.commentId) {
        const rule = rules.price_comment
        if (!rule.enabled || !rule.text || !asksPrice(input.text)) return
        const text = renderAutomation(rule.text, valuesFor(facts, input.garageName))
        const outcome = await deliver({
          key: 'price_comment',
          ref: input.commentId,
          connection,
          facts,
          out: { as: 'private_reply', commentId: input.commentId, text },
          now,
        })
        const publicText = typeof rule.settings.publicReplyText === 'string' ? rule.settings.publicReplyText.trim() : ''
        if (outcome === 'sent' && rule.settings.publicReply === true && publicText) {
          await deliver({
            key: 'price_comment',
            ref: `public:${input.commentId}`,
            connection,
            facts,
            out: {
              as: 'public_reply',
              commentId: input.commentId,
              text: renderAutomation(publicText, valuesFor(facts, input.garageName)),
            },
            now,
            capped: false,
          })
        }
        return
      }

      const rule = rules.closed_hours
      if (input.kind !== 'message' || !rule.enabled || !rule.text) return
      const today = istDateKey(now)
      const { hours, holidays } = await repo.hours(connection.vendorId, today, addDays(today, 14))
      if (openAt(now, hours, holidays)) return
      const text = renderAutomation(
        rule.text,
        valuesFor(facts, input.garageName, { time: openingWords(nextOpening(now, hours, holidays), now) })
      )
      await deliver({
        key: 'closed_hours',
        // One per 12-hour stretch, whatever arrives at once.
        ref: `h${Math.floor(now.getTime() / AUTOMATION_LIMITS.closedHoursEveryMs)}`,
        connection,
        facts,
        out: { as: 'dm', text },
        now,
      })
    } catch (err) {
      log.error({ ...errInfo(err), enquiryId: input.enquiryId }, 'enquiry_automation:inbound_failed')
    }
  },

  /**
   * A booking for an enquiry from Instagram or WhatsApp ("Book it", or a
   * pay-link booking paid): its confirmation, once per booking (`ref`).
   * Never throws.
   */
  async onBooked(
    input: { vendorId: string; enquiryId: string; ref: string; at: Date; services: string[] },
    now = new Date()
  ) {
    try {
      if (!(await automationsOn(input.vendorId))) return
      const facts = await repo.facts(input.vendorId, input.enquiryId)
      if (!facts) return
      const channel = replyChannel(facts)
      if (!channel) return
      const rules = await rulesFor(input.vendorId)
      const rule = rules.booking_confirmation
      if (!rule.enabled || !rule.text) return
      const connection = await repo.connection(input.vendorId, channel)
      if (!connection || connection.status === 'disconnected' || connection.status === 'choosing') return
      const garage = await repo.garage(input.vendorId)
      if (!garage) return
      const words = bookedWords(input.at)
      const service = input.services.join(', ') || null
      const text = renderAutomation(rule.text, valuesFor(facts, garage.businessName, { ...words, service }))
      const out = await bookingMessage(
        facts,
        channel,
        connection,
        text,
        {
          name: 'detlio_booking_confirmed',
          params: [service ?? 'car service', `${words.date}, ${words.time}`, garage.businessName],
        },
        now
      )
      if (typeof out === 'string') {
        const claim = await repo.claimSend(input.vendorId, input.enquiryId, 'booking_confirmation', input.ref, now, {
          status: 'skipped',
          errorCode: out,
        })
        if (!claim) return
        await note(input.vendorId, input.enquiryId, couldNotSendLine('booking_confirmation', out), now)
        return
      }
      await deliver({
        key: 'booking_confirmation',
        ref: input.ref,
        connection,
        facts,
        out,
        now,
        noteOnFail: true,
      })
    } catch (err) {
      log.error({ ...errInfo(err), enquiryId: input.enquiryId }, 'enquiry_automation:booked_failed')
    }
  },

  /** The evening-before reminders (18:00–21:59 IST) for tomorrow's held jobs. */
  async sweepReminders(now: Date, budget: () => boolean) {
    const day = reminderDay(now)
    if (!day) return 0
    let sent = 0
    const candidates = await repo.reminderCandidates(istMidnight(day), istMidnight(addDays(day, 1)), AUTOMATION_SWEEP.batch)
    for (const candidate of candidates) {
      if (!budget()) break
      const rules = await rulesFor(candidate.vendorId)
      const rule = rules.day_before_reminder
      if (!rule.enabled || !rule.text) continue
      const facts = await repo.facts(candidate.vendorId, candidate.enquiryId)
      const channel = facts ? replyChannel(facts) : null
      if (!facts || !channel) continue
      const connection = await repo.connection(candidate.vendorId, channel)
      const job = await repo.job(candidate.vendorId, candidate.jobId)
      const garage = await repo.garage(candidate.vendorId)
      if (!connection || !job || !garage) continue
      const words = bookedWords(job.scheduledAt)
      const service = job.services.join(', ') || null
      const text = renderAutomation(rule.text, valuesFor(facts, garage.businessName, { ...words, service }))
      const out = await bookingMessage(
        facts,
        channel,
        connection,
        text,
        { name: 'detlio_booking_reminder', params: [service ?? 'car service', words.time, garage.businessName] },
        now
      )
      if (typeof out === 'string') {
        await repo.claimSend(candidate.vendorId, candidate.enquiryId, 'day_before_reminder', candidate.jobId, now, {
          status: 'skipped',
          errorCode: out,
        })
        continue
      }
      if ((await deliver({ key: 'day_before_reminder', ref: candidate.jobId, connection, facts, out, now })) === 'sent') sent += 1
    }
    return sent
  },

  /** The thanks, 2 hours after a job is marked done, inside the reply window only. */
  async sweepThanks(now: Date, budget: () => boolean) {
    let sent = 0
    for (const candidate of await repo.thanksCandidates(now, AUTOMATION_SWEEP.batch)) {
      if (!budget()) break
      const rule = (await rulesFor(candidate.vendorId)).thanks
      if (!rule.enabled || !rule.text) continue
      const facts = await repo.facts(candidate.vendorId, candidate.enquiryId)
      const channel = facts ? replyChannel(facts) : null
      if (!facts || !channel) continue
      const connection = await repo.connection(candidate.vendorId, channel)
      const job = await repo.job(candidate.vendorId, candidate.jobId)
      const garage = await repo.garage(candidate.vendorId)
      if (!connection || !job || !garage) continue
      const plan = await replyPlan(facts, channel, now)
      if (plan.as !== 'dm') {
        await repo.claimSend(candidate.vendorId, candidate.enquiryId, 'thanks', candidate.jobId, now, {
          status: 'skipped',
          errorCode: 'window',
        })
        continue
      }
      const text = renderAutomation(
        rule.text,
        valuesFor(facts, garage.businessName, { service: job.services.join(', ') || null })
      )
      if ((await deliver({ key: 'thanks', ref: candidate.jobId, connection, facts, out: { as: 'dm', text }, now })) === 'sent') {
        sent += 1
      }
    }
    return sent
  },

  /** The nudge: a push to the garage (the seat it was given to, else everyone) once per unanswered message. */
  async sweepNudges(now: Date, budget: () => boolean) {
    let sent = 0
    for (const candidate of await repo.nudgeCandidates(now, AUTOMATION_SWEEP.batch)) {
      if (!budget()) break
      const rule = (await rulesFor(candidate.vendorId)).follow_up_nudge
      if (!rule.enabled) continue
      const claim = await repo.claimSend(
        candidate.vendorId,
        candidate.id,
        'follow_up_nudge',
        candidate.lastInboundAt.toISOString(),
        now
      )
      if (!claim) continue
      const facts = await repo.facts(candidate.vendorId, candidate.id)
      const channel = facts ? replyChannel(facts) : null
      try {
        await pushService.sendNow(
          { audience: 'garage', vendorId: candidate.vendorId, ...(candidate.userId ? { userId: candidate.userId } : {}) },
          garageEnquiryNudge(candidate.id, channel ?? 'instagram')
        )
        await repo.finishSend(claim, 'sent', now)
        sent += 1
      } catch (err) {
        await repo.finishSend(claim, 'failed', now, { errorCode: 'push' })
        log.error({ ...errInfo(err), enquiryId: candidate.id }, 'enquiry_automation:nudge_failed')
      }
    }
    return sent
  },
}
