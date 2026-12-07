/**
 * The garage app's re-ring (owner, 5 Dec 2026): a new booking rings the
 * garage's phones again about every minute until someone answers it, so a
 * phone in a pocket keeps ringing. Pure and clock-free; modules/push reads
 * the candidates and sends, `POST /api/v1/ops/booking-ring` runs it (an
 * outside scheduler, every minute) and the pending-digest cron runs it too,
 * so it still happens every 10 minutes if that schedule is missing.
 *
 * No table: whether a booking rings now is worked out from the booking alone.
 * A booking rings while all of these hold:
 *
 * - it is pending and paid, with no open suggested times (those are an
 *   answer, 0041), and its slot is still ahead;
 * - its time to answer (`respond_by`, 0042) has not passed: **it stops at
 *   the deadline**, whether or not AUTO_CANCEL_UNANSWERED cancels it then;
 * - the deadline is at most `ringMinutes` away, where that is the garage's
 *   answer window (GARAGE_RESPONSE_MINUTES) and never more than 30. So it
 *   rings only while the garage's clock runs (a booking paid while the
 *   garage is shut waits for the morning, quietly) and **at most 30 times**
 *   a booking, a minute apart, whatever the window is set to;
 * - its new-booking notification went at least a minute ago (the first
 *   ring is that notification).
 *
 * Bookings with no deadline (from before 0042, or unpaid) never re-ring.
 * Who: the garage's phones only (not browsers), on the same terms as every
 * garage notification: an active Owner or Staff seat, out of the Bin. Both
 * seats can answer a booking. Detlio support never registers a phone.
 */

const MINUTE_MS = 60 * 1000

/** How often a waiting booking rings again (the scheduler's period). */
export const RING_EVERY_MS = MINUTE_MS
/** The longest a booking rings for, so it is never more than 30 rings. */
export const RING_MAX_MINUTES = 30
/** The new-booking notification itself is the first ring. */
export const RING_FIRST_AFTER_MS = MINUTE_MS
/** Bookings rung a run at most; the soonest deadlines first. */
export const RING_BATCH = 100
/**
 * A booking already rung within this long is skipped by this server
 * instance, so two runs that overlap (the minute's and the digest's) don't
 * ring twice in a row. Under RING_EVERY_MS so a run a little early still rings.
 */
export const RING_REPEAT_GUARD_MS = 45 * 1000

export interface RingRange {
  from: Date
  to: Date
}

/** The minutes before its deadline that a booking rings for. */
export function ringMinutes(windowMins: number): number {
  return Math.max(1, Math.min(windowMins, RING_MAX_MINUTES))
}

/** respond_by in (now, now + ringMinutes]: the deadlines whose booking may ring now. */
export function ringRange(now: Date, windowMins: number): RingRange {
  return { from: now, to: new Date(now.getTime() + ringMinutes(windowMins) * MINUTE_MS) }
}

/** What the rule reads from a booking. */
export interface RingCandidate {
  status: string
  paymentStatus: string | null
  hasOpenProposal: boolean
  respondBy: Date | null
  scheduledAt: Date
  /** When its new-booking notification went: the payment's time, else the booking's. */
  announcedAt: Date
}

/**
 * Whether this booking rings now. The repository narrows to `ringRange` in
 * SQL; this is the rule, checked again on every row before anything is sent.
 */
export function ringDue(booking: RingCandidate, now: Date, windowMins: number): boolean {
  if (booking.status !== 'pending' || booking.paymentStatus !== 'paid' || booking.hasOpenProposal) return false
  if (!booking.respondBy) return false
  const at = now.getTime()
  const deadline = booking.respondBy.getTime()
  if (deadline <= at || deadline - at > ringMinutes(windowMins) * MINUTE_MS) return false
  if (booking.scheduledAt.getTime() <= at) return false
  return at - booking.announcedAt.getTime() >= RING_FIRST_AFTER_MS
}

/**
 * The per-instance guard: true (and remembered) for a booking not rung in
 * the last RING_REPEAT_GUARD_MS. Old entries are dropped as it goes, so it
 * never grows past the bookings of the last few minutes.
 */
export function createRingGuard(guardMs = RING_REPEAT_GUARD_MS) {
  const last = new Map<string, number>()
  return (bookingId: string, now: number): boolean => {
    for (const [id, at] of last) if (now - at >= guardMs) last.delete(id)
    if (last.has(bookingId)) return false
    last.set(bookingId, now)
    return true
  }
}
