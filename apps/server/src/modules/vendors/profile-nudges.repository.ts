import { sql, type SQL } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { NOT_IN_BIN } from './vendors.predicates.js'

/** A garage the weekly profile nudge may go to, before its checklist is read. */
export interface NudgeCandidate {
  vendorId: string
  ownerId: string
}

/** Which channels count as "the owner has notifications on": the ones that are set up. */
export interface NudgeChannels {
  browsers: boolean
  phones: boolean
}

/** The owner's own seat on the garage, still active. */
const OWNER_SEAT = sql`
  JOIN user_member_mapping m
    ON m.user_id = v.owner_id AND m.vendor_id = v.id AND m.status = 'active' AND m.role = 'vendor_admin'`

/** The owner has a device to send to, on a channel that is set up. */
function ownerHasDevice(channels: NudgeChannels): SQL {
  const phones = channels.phones
    ? sql`EXISTS (SELECT 1 FROM push_devices pd ${OWNER_SEAT}
                   WHERE pd.vendor_id = v.id AND pd.user_id = v.owner_id AND pd.audience = 'garage')`
    : sql`false`
  const browsers = channels.browsers
    ? sql`EXISTS (SELECT 1 FROM push_subscriptions ps ${OWNER_SEAT}
                   WHERE ps.vendor_id = v.id AND ps.user_id = v.owner_id AND ps.audience = 'garage')`
    : sql`false`
  return sql`(${phones} OR ${browsers})`
}

/** A booking waiting for the garage's answer right now: its ring may be going. */
const NO_PENDING_BOOKING = sql`NOT EXISTS (SELECT 1 FROM bookings b WHERE b.vendor_id = v.id AND b.status = 'pending')`

/**
 * The weekly profile nudge's reads and its claim (0092, lib/profile-nudge.ts).
 * One read at a time; the caller reads each garage's checklist after.
 */
export const profileNudgesRepository = {
  /**
   * Garages that may get a nudge now: active, not in the Bin or purged, not
   * nudged in the last 7 days, the owner reachable, and no booking waiting
   * for an answer. The longest since a run read their checklist first (never
   * read first), so complete garages, which are never sent to, go to the back
   * and can't fill every batch.
   */
  async candidates(cutoff: Date, channels: NudgeChannels, limit: number): Promise<NudgeCandidate[]> {
    const rows = await db.execute<{ vendor_id: string; owner_id: string }>(sql`
      SELECT v.id AS vendor_id, v.owner_id
        FROM vendors v
       WHERE v.status = 'active'
         AND ${NOT_IN_BIN}
         AND v.purged_at IS NULL
         AND v.owner_id IS NOT NULL
         AND (v.profile_nudge_sent_at IS NULL OR v.profile_nudge_sent_at <= ${cutoff.toISOString()}::timestamptz)
         AND ${ownerHasDevice(channels)}
         AND ${NO_PENDING_BOOKING}
       ORDER BY v.profile_nudge_checked_at ASC NULLS FIRST, v.id
       LIMIT ${limit}
    `)
    return Array.from(rows, (row) => ({ vendorId: row.vendor_id, ownerId: row.owner_id }))
  },

  /**
   * Marks the garage nudged now, if it still may be: not nudged in the last 7
   * days (another run may have just sent) and no booking waiting (one may
   * have come in while its checklist was read). False: send nothing.
   */
  async claim(vendorId: string, now: Date, cutoff: Date): Promise<boolean> {
    const rows = await db.execute<{ id: string }>(sql`
      UPDATE vendors v
         SET profile_nudge_sent_at = ${now.toISOString()}::timestamptz,
             profile_nudge_checked_at = ${now.toISOString()}::timestamptz
       WHERE v.id = ${vendorId}
         AND (v.profile_nudge_sent_at IS NULL OR v.profile_nudge_sent_at <= ${cutoff.toISOString()}::timestamptz)
         AND ${NO_PENDING_BOOKING}
      RETURNING v.id
    `)
    return Array.from(rows).length > 0
  },

  /** A run read this garage's checklist and sent nothing (complete, or refused): to the back of the queue. */
  async markChecked(vendorId: string, now: Date): Promise<void> {
    await db.execute(sql`
      UPDATE vendors SET profile_nudge_checked_at = ${now.toISOString()}::timestamptz WHERE id = ${vendorId}
    `)
  },
}
