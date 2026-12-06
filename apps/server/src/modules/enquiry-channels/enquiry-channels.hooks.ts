import { runInBackground } from '../../lib/background.js'
import { env } from '../../lib/env.js'
import { AUTOMATION_SWEEP } from '../../lib/enquiry-automations.js'
import { istDayLabel, istTimeLabel } from '../../lib/ist.js'
import { logger } from '../../lib/logger.js'
import { automationsEngine } from './enquiry-channels.automations.js'
import { errInfo } from './enquiry-channels.meta.js'
import { ingestService, WEBHOOK_PROCESSING } from './enquiry-channels.ingest.js'
import { channelsRepository as repo } from './enquiry-channels.repository.js'
import { OUTBOUND_STALE_MS } from './enquiry-channels.send.js'

/**
 * Where the rest of the server tells Enquiries part B (0089) something
 * happened. Each runs after the response and never fails its caller.
 */

const log = logger.child({ module: 'enquiry-channels' })

const EVENTS_KEPT_MS = 14 * 24 * 60 * 60 * 1000

export const channelHooks = {
  /** "Book it" made a job for the enquiry: its booking confirmation, if the garage has it on. */
  bookedAtGarage(input: { vendorId: string; enquiryId: string; jobId: string; at: Date; services: string[] }) {
    runInBackground('enquiry_booking_confirmation', () =>
      automationsEngine.onBooked({
        vendorId: input.vendorId,
        enquiryId: input.enquiryId,
        ref: input.jobId,
        at: input.at,
        services: input.services,
      })
    )
  },

  /**
   * A Detlio booking was paid (exactly once per booking). Paid through an
   * enquiry's pay link, the enquiry is linked to it and booked, a system
   * line says so, and the confirmation goes.
   */
  paidBooking(bookingId: string) {
    if (!env.garageBook || !env.enquiries) return
    // Its errors logged by name and code only (a database error can quote values).
    runInBackground('enquiry_pay_link_booked', () =>
      channelHooks.linkPaidBooking(bookingId).catch((err: unknown) => log.error({ ...errInfo(err), bookingId }, 'enquiry_channels:pay_link_booked_failed'))
    )
  },

  async linkPaidBooking(bookingId: string, now = new Date()) {
    const booking = await repo.bookingFacts(bookingId)
    if (!booking?.ownLinkId) return
    const link = await repo.enquiryForPayLink(booking.ownLinkId)
    if (!link || link.vendorId !== booking.vendorId) return
    const linked = await repo.transaction(async (tx) => {
      await repo.lockEnquiry(tx, link.enquiryId)
      if (!(await repo.linkBooking(tx, link.enquiryId, bookingId, now))) return false
      await repo.addMessage(tx, {
        vendorId: link.vendorId,
        enquiryId: link.enquiryId,
        direction: 'out',
        channel: 'note',
        kind: 'system',
        body: `Paid online · booked for ${istDayLabel(booking.scheduledAt)}, ${istTimeLabel(booking.scheduledAt)}`,
        status: 'sent',
        at: now,
      })
      return true
    })
    if (!linked) return
    log.info({ vendorId: link.vendorId, enquiryId: link.enquiryId, bookingId }, 'enquiry_channels:pay_link_booked')
    const garage = await repo.garage(link.vendorId)
    if (!garage?.enquiriesEnabled) return
    await automationsEngine.onBooked(
      {
        vendorId: link.vendorId,
        enquiryId: link.enquiryId,
        ref: bookingId,
        at: booking.scheduledAt,
        services: await repo.bookingServiceNames(bookingId),
      },
      now
    )
  },

  /**
   * The 10-minute ops sweep's share (ops.service pendingDigest): webhook
   * events due again (at most 20, within the time box), the nudges, the
   * day-before reminders and the thanks, replies stuck pending failed, then
   * the old inbox rows, handoffs, early statuses and AI counts cleared.
   * Meta's deletion and deauthorize requests that matched no connection are
   * counted for ops (`pendingMetaRequests`). Batched and time-boxed well
   * inside Vercel's 60 s; a dry run only counts.
   */
  async sweep(options: { dryRun: boolean }, now = new Date()) {
    if (!env.garageBook || !env.enquiries) return { enabled: false as const }
    if (options.dryRun) {
      return {
        enabled: true as const,
        pendingEvents: await repo.countPendingEvents(),
        pendingMetaRequests: await repo.countPendingDeletions(),
      }
    }
    const started = Date.now()
    const deadline = started + AUTOMATION_SWEEP.budgetMs
    const budget = () => Date.now() < deadline
    let retried = 0
    while (retried < WEBHOOK_PROCESSING.sweepEvents && budget()) {
      const outcome = await ingestService.processEvent(null, { now, deadline })
      if (outcome === 'none' || outcome === 'off') break
      retried += 1
    }
    const nudges = await automationsEngine.sweepNudges(now, budget)
    const reminders = await automationsEngine.sweepReminders(now, budget)
    const thanks = await automationsEngine.sweepThanks(now, budget)
    const failedReplies = await repo.failStaleOutbound(new Date(now.getTime() - OUTBOUND_STALE_MS), now)
    const purged = await repo.purgeEvents(new Date(now.getTime() - EVENTS_KEPT_MS))
    await repo.purgeHandoffs(new Date(now.getTime() - 24 * 60 * 60 * 1000))
    await repo.purgeEarlyStatuses(new Date(now.getTime() - 60 * 60 * 1000))
    await repo.purgeAiUsage(new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000))
    const pendingMetaRequests = await repo.countPendingDeletions()
    const result = { enabled: true as const, retried, nudges, reminders, thanks, failedReplies, purged, pendingMetaRequests }
    if (retried + nudges + reminders + thanks + failedReplies + purged > 0) log.info(result, 'enquiry_channels:swept')
    if (pendingMetaRequests > 0) log.warn({ pendingMetaRequests }, 'enquiry_channels:meta_requests_pending')
    return result
  },
}
