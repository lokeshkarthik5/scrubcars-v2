import { and, eq, inArray, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { notificationSends, pushDevices, pushSubscriptions, users } from '../../db/schema.js'
import type { DevicePlatform } from '../../lib/expo-push.js'
import type { PushAudience, ScheduledPushKind } from '../../lib/push.js'
import { NOT_IN_BIN } from '../vendors/vendors.predicates.js'

/** A subscription as the sender needs it: where to, and the keys. */
export type SubscriptionRow = {
  id: string
  endpoint: string
  p256dh: string
  auth: string
}

/** A booking the cron may send a scheduled notification for. */
export interface ScheduledCandidateRow {
  id: string
  userId: string
  vendorId: string
  status: string
  bookingType: string
  scheduledAt: Date
  createdAt: Date
  respondBy: Date | null
  paymentStatus: string | null
  hasOpenProposal: boolean
  businessName: string
  /** The booked services' names, in order. */
  serviceNames: string[]
}

/** A booking the re-ring may ring its garage's phones for (lib/booking-ring.ts). */
export interface RingCandidateRow {
  id: string
  vendorId: string
  status: string
  bookingType: string
  scheduledAt: Date
  announcedAt: Date
  respondBy: Date | null
  paymentStatus: string | null
  hasOpenProposal: boolean
  businessName: string
  serviceNames: string[]
}

/** A phone as the sender needs it: where to, and which kind. */
export type DeviceRow = {
  id: string
  token: string
  platform: DevicePlatform
  /** 0086: the app has the garage ring channel (null: unknown, an older app). */
  ringChannel: boolean | null
}

type Scope = { userId: string; audience: PushAudience; vendorId: string | null }

const toDate = (value: Date | string | null): Date | null =>
  value === null ? null : value instanceof Date ? value : new Date(value)

export const pushRepository = {
  /**
   * Stores this browser's subscription for this person (and garage), or
   * moves an existing one to them: one endpoint is one browser, and the
   * last person to turn notifications on in it is who it belongs to.
   */
  async upsertSubscription(input: {
    endpoint: string
    p256dh: string
    auth: string
    userId: string
    audience: PushAudience
    vendorId: string | null
    deviceLabel: string | null
  }) {
    const [row] = await db
      .insert(pushSubscriptions)
      .values(input)
      .onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: {
          p256dh: input.p256dh,
          auth: input.auth,
          userId: input.userId,
          audience: input.audience,
          vendorId: input.vendorId,
          deviceLabel: input.deviceLabel,
          failureCount: 0,
        },
      })
      .returning({ id: pushSubscriptions.id })
    return row
  },

  /**
   * Keeps the newest `keep` of a person's subscriptions for one app (and
   * garage); deletes the rest. Answers how many went.
   */
  async pruneSubscriptions(scope: { userId: string; audience: PushAudience; vendorId: string | null }, keep: number) {
    const rows = await db
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(scopeWhere(scope))
      .orderBy(sql`${pushSubscriptions.createdAt} desc`, sql`${pushSubscriptions.id} desc`)
    const extra = rows.slice(keep).map((row) => row.id)
    if (extra.length === 0) return 0
    await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, extra))
    return extra.length
  },

  /** This browser's subscription, only if it is this person's (and garage's). */
  async findOwnSubscription(
    scope: { userId: string; audience: PushAudience; vendorId: string | null },
    endpoint: string
  ): Promise<SubscriptionRow | undefined> {
    const [row] = await db
      .select({
        id: pushSubscriptions.id,
        endpoint: pushSubscriptions.endpoint,
        p256dh: pushSubscriptions.p256dh,
        auth: pushSubscriptions.auth,
      })
      .from(pushSubscriptions)
      .where(and(scopeWhere(scope), eq(pushSubscriptions.endpoint, endpoint)))
      .limit(1)
    return row
  },

  /** Deletes this browser's subscription if it is this person's; answers whether it was. */
  async deleteOwnSubscription(
    scope: { userId: string; audience: PushAudience; vendorId: string | null },
    endpoint: string
  ): Promise<boolean> {
    const rows = await db
      .delete(pushSubscriptions)
      .where(and(scopeWhere(scope), eq(pushSubscriptions.endpoint, endpoint)))
      .returning({ id: pushSubscriptions.id })
    return rows.length > 0
  },

  /** How many devices a person has turned on, for one app (and garage). */
  async countSubscriptions(scope: { userId: string; audience: PushAudience; vendorId: string | null }) {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(pushSubscriptions)
      .where(scopeWhere(scope))
    return row?.count ?? 0
  },

  /**
   * A customer's devices and their two switches. Only an active account's;
   * a suspended one gets nothing.
   */
  async listCustomerSubscriptions(userId: string) {
    return db
      .select({
        id: pushSubscriptions.id,
        endpoint: pushSubscriptions.endpoint,
        p256dh: pushSubscriptions.p256dh,
        auth: pushSubscriptions.auth,
        pushBookingUpdates: users.pushBookingUpdates,
        pushReminders: users.pushReminders,
      })
      .from(pushSubscriptions)
      .innerJoin(users, eq(users.id, pushSubscriptions.userId))
      .where(
        and(
          eq(pushSubscriptions.userId, userId),
          eq(pushSubscriptions.audience, 'customer'),
          eq(users.status, 'active')
        )
      )
  },

  /**
   * Every device of a garage's team: subscriptions turned on for this garage
   * by someone who still holds an active seat there (owner or operator),
   * while the garage is out of the Bin. A seat removed or suspended, or the
   * garage binned, and that device hears nothing more about it.
   */
  /** Every seat's, or with `userId` that one seat's (0088). */
  async listGarageSubscriptions(vendorId: string, userId?: string): Promise<SubscriptionRow[]> {
    const rows = await db.execute<SubscriptionRow>(sql`
      SELECT ps.id, ps.endpoint, ps.p256dh, ps.auth
        FROM push_subscriptions ps
        JOIN user_member_mapping m
          ON m.user_id = ps.user_id
         AND m.vendor_id = ps.vendor_id
         AND m.status = 'active'
         AND m.role IN ('vendor_admin', 'vendor_operator')
        JOIN vendors v ON v.id = ps.vendor_id
       WHERE ps.vendor_id = ${vendorId}
         AND ps.audience = 'garage'
         AND ${userId ? sql`ps.user_id = ${userId}` : sql`true`}
         AND ${NOT_IN_BIN}
    `)
    return Array.from(rows)
  },

  // ─── Phones (push_devices, 0067): the same shapes as the browsers above ────

  /**
   * Stores this phone for this person (and garage), or moves an existing
   * token to them: one token is one installed app, and the last person to
   * turn notifications on in it is who it belongs to.
   */
  async upsertDevice(input: {
    token: string
    platform: DevicePlatform
    userId: string
    audience: PushAudience
    vendorId: string | null
    /** Unsaid (an older app) is null, so a downgraded app is never sent a channel it lacks. */
    ringChannel?: boolean
  }) {
    const ringChannel = input.ringChannel ?? null
    const [row] = await db
      .insert(pushDevices)
      .values({ ...input, ringChannel })
      .onConflictDoUpdate({
        target: pushDevices.token,
        set: {
          platform: input.platform,
          userId: input.userId,
          audience: input.audience,
          vendorId: input.vendorId,
          ringChannel,
          updatedAt: sql`now()`,
          failureCount: 0,
        },
      })
      .returning({ id: pushDevices.id })
    return row
  },

  /** Keeps the newest `keep` of a person's phones for one app (and garage); deletes the rest. */
  async pruneDevices(scope: Scope, keep: number) {
    const rows = await db
      .select({ id: pushDevices.id })
      .from(pushDevices)
      .where(deviceScopeWhere(scope))
      .orderBy(sql`${pushDevices.updatedAt} desc`, sql`${pushDevices.id} desc`)
    const extra = rows.slice(keep).map((row) => row.id)
    if (extra.length === 0) return 0
    await db.delete(pushDevices).where(inArray(pushDevices.id, extra))
    return extra.length
  },

  /** Deletes this phone if it is this person's (and garage's); answers whether it was. */
  async deleteOwnDevice(scope: Scope, token: string): Promise<boolean> {
    const rows = await db
      .delete(pushDevices)
      .where(and(deviceScopeWhere(scope), eq(pushDevices.token, token)))
      .returning({ id: pushDevices.id })
    return rows.length > 0
  },

  /** How many phones a person has turned on, for one app (and garage). */
  async countDevices(scope: Scope) {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(pushDevices)
      .where(deviceScopeWhere(scope))
    return row?.count ?? 0
  },

  /** A customer's phones and their two switches. Only an active account's. */
  async listCustomerDevices(userId: string) {
    return db
      .select({
        id: pushDevices.id,
        token: pushDevices.token,
        platform: pushDevices.platform,
        ringChannel: pushDevices.ringChannel,
        pushBookingUpdates: users.pushBookingUpdates,
        pushReminders: users.pushReminders,
      })
      .from(pushDevices)
      .innerJoin(users, eq(users.id, pushDevices.userId))
      .where(and(eq(pushDevices.userId, userId), eq(pushDevices.audience, 'customer'), eq(users.status, 'active')))
  },

  /** This person's own phones in this scope (the one named, when a token is given). */
  async listOwnDevices(scope: Scope, token?: string): Promise<DeviceRow[]> {
    return db
      .select({
        id: pushDevices.id,
        token: pushDevices.token,
        platform: pushDevices.platform,
        ringChannel: pushDevices.ringChannel,
      })
      .from(pushDevices)
      .where(and(deviceScopeWhere(scope), token === undefined ? undefined : eq(pushDevices.token, token)))
  },

  /**
   * Every phone of a garage's team, on the same terms as the browsers: turned
   * on for this garage by someone who still holds an active seat there, while
   * the garage is out of the Bin.
   */
  /** Every seat's, or with `userId` that one seat's (0088). */
  async listGarageDevices(vendorId: string, userId?: string): Promise<DeviceRow[]> {
    const rows = await db.execute<DeviceRow>(sql`
      SELECT pd.id, pd.token, pd.platform, pd.ring_channel AS "ringChannel"
        FROM push_devices pd
        JOIN user_member_mapping m
          ON m.user_id = pd.user_id
         AND m.vendor_id = pd.vendor_id
         AND m.status = 'active'
         AND m.role IN ('vendor_admin', 'vendor_operator')
        JOIN vendors v ON v.id = pd.vendor_id
       WHERE pd.vendor_id = ${vendorId}
         AND pd.audience = 'garage'
         AND ${userId ? sql`pd.user_id = ${userId}` : sql`true`}
         AND ${NOT_IN_BIN}
    `)
    return Array.from(rows)
  },

  async markDeviceSent(id: string, at: Date) {
    await db.update(pushDevices).set({ lastSuccessAt: at, failureCount: 0 }).where(eq(pushDevices.id, id))
  },

  /** One more failure in a row; answers the new count. */
  async markDeviceFailed(id: string): Promise<number> {
    const [row] = await db
      .update(pushDevices)
      .set({ failureCount: sql`${pushDevices.failureCount} + 1` })
      .where(eq(pushDevices.id, id))
      .returning({ failureCount: pushDevices.failureCount })
    return row?.failureCount ?? 0
  },

  async deleteDevice(id: string) {
    await db.delete(pushDevices).where(eq(pushDevices.id, id))
  },

  async getPreferences(userId: string) {
    const [row] = await db
      .select({ pushBookingUpdates: users.pushBookingUpdates, pushReminders: users.pushReminders })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
    return row
  },

  async setPreferences(userId: string, set: { pushBookingUpdates?: boolean; pushReminders?: boolean }) {
    const [row] = await db
      .update(users)
      .set(set)
      .where(eq(users.id, userId))
      .returning({ pushBookingUpdates: users.pushBookingUpdates, pushReminders: users.pushReminders })
    return row
  },

  async markSent(id: string, at: Date) {
    await db
      .update(pushSubscriptions)
      .set({ lastSuccessAt: at, failureCount: 0 })
      .where(eq(pushSubscriptions.id, id))
  },

  /** One more failure in a row; answers the new count. */
  async markFailed(id: string): Promise<number> {
    const [row] = await db
      .update(pushSubscriptions)
      .set({ failureCount: sql`${pushSubscriptions.failureCount} + 1` })
      .where(eq(pushSubscriptions.id, id))
      .returning({ failureCount: pushSubscriptions.failureCount })
    return row?.failureCount ?? 0
  },

  async deleteSubscription(id: string) {
    await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, id))
  },

  /**
   * Claims a scheduled notification for a booking. True only for the one
   * caller whose insert went in: a second run, at the same moment or later,
   * finds the row and sends nothing.
   */
  async claimScheduled(bookingId: string, kind: ScheduledPushKind): Promise<boolean> {
    const rows = await db
      .insert(notificationSends)
      .values({ bookingId, kind })
      .onConflictDoNothing({ target: [notificationSends.bookingId, notificationSends.kind] })
      .returning({ id: notificationSends.id })
    return rows.length > 0
  },

  /**
   * Bookings that may be due a scheduled notification of `kind` with
   * `column` (scheduled_at or respond_by) in (from, to], not yet sent, and
   * with someone to send it to: a customer device of an account with
   * reminders on, or for `respond_soon` a device of the garage. Oldest
   * first, at most `limit`. Only narrows: lib/push-reminders.ts decides.
   */
  async listScheduledCandidates(input: {
    kind: ScheduledPushKind
    from: Date
    to: Date
    limit: number
  }): Promise<ScheduledCandidateRow[]> {
    const column = input.kind === 'respond_soon' ? sql`b.respond_by` : sql`b.scheduled_at`
    const status = input.kind === 'respond_soon' ? sql`'pending'` : sql`'confirmed'`
    const audience =
      input.kind === 'respond_soon'
        ? sql`(EXISTS (SELECT 1 FROM push_subscriptions ps
                        WHERE ps.vendor_id = b.vendor_id AND ps.audience = 'garage')
               OR EXISTS (SELECT 1 FROM push_devices pd
                           WHERE pd.vendor_id = b.vendor_id AND pd.audience = 'garage'))`
        : sql`u.push_reminders AND u.status = 'active'
              AND (EXISTS (SELECT 1 FROM push_subscriptions ps
                            WHERE ps.user_id = b.user_id AND ps.audience = 'customer')
                   OR EXISTS (SELECT 1 FROM push_devices pd
                               WHERE pd.user_id = b.user_id AND pd.audience = 'customer'))`
    const rows = await db.execute<{
      id: string
      user_id: string
      vendor_id: string
      status: string
      booking_type: string
      scheduled_at: Date | string
      created_at: Date | string
      respond_by: Date | string | null
      payment_status: string | null
      has_open_proposal: boolean
      business_name: string
      service_names: string[] | null
    }>(sql`
      SELECT b.id, b.user_id, b.vendor_id, b.status::text AS status, b.booking_type::text AS booking_type,
             b.scheduled_at, b.created_at, b.respond_by,
             p.status::text AS payment_status,
             EXISTS (SELECT 1 FROM booking_time_proposals tp
                      WHERE tp.booking_id = b.id AND tp.status = 'open') AS has_open_proposal,
             v.business_name,
             (SELECT array_agg(bi.name ORDER BY bi.sort_order, bi.created_at)
                FROM booking_items bi WHERE bi.booking_id = b.id AND NOT bi.is_addon) AS service_names
        FROM bookings b
        JOIN users u ON u.id = b.user_id
        JOIN vendors v ON v.id = b.vendor_id
        LEFT JOIN payments p ON p.booking_id = b.id
       WHERE b.status = ${status}
         AND ${column} > ${input.from.toISOString()}::timestamptz
         AND ${column} <= ${input.to.toISOString()}::timestamptz
         AND NOT EXISTS (SELECT 1 FROM notification_sends ns
                          WHERE ns.booking_id = b.id AND ns.kind = ${input.kind})
         AND ${audience}
       ORDER BY ${column} ASC, b.id ASC
       LIMIT ${input.limit}
    `)
    return Array.from(rows).map((row) => ({
      id: row.id,
      userId: row.user_id,
      vendorId: row.vendor_id,
      status: row.status,
      bookingType: row.booking_type,
      scheduledAt: toDate(row.scheduled_at)!,
      createdAt: toDate(row.created_at)!,
      respondBy: toDate(row.respond_by),
      paymentStatus: row.payment_status,
      hasOpenProposal: row.has_open_proposal === true,
      businessName: row.business_name,
      serviceNames: row.service_names ?? [],
    }))
  },

  /**
   * Bookings that may ring their garage again (lib/booking-ring.ts): paid,
   * pending, no open suggested times, `respond_by` in (from, to], and a
   * phone of the garage to ring. Soonest deadline first, at most `limit`.
   * Only narrows: the rule decides. One query, no claim (nothing is stored).
   */
  async listRingCandidates(input: { from: Date; to: Date; limit: number }): Promise<RingCandidateRow[]> {
    const rows = await db.execute<{
      id: string
      vendor_id: string
      status: string
      booking_type: string
      scheduled_at: Date | string
      announced_at: Date | string
      respond_by: Date | string | null
      payment_status: string | null
      has_open_proposal: boolean
      business_name: string
      service_names: string[] | null
    }>(sql`
      SELECT b.id, b.vendor_id, b.status::text AS status, b.booking_type::text AS booking_type,
             b.scheduled_at, COALESCE(p.paid_at, b.created_at) AS announced_at, b.respond_by,
             p.status::text AS payment_status,
             EXISTS (SELECT 1 FROM booking_time_proposals tp
                      WHERE tp.booking_id = b.id AND tp.status = 'open') AS has_open_proposal,
             v.business_name,
             (SELECT array_agg(bi.name ORDER BY bi.sort_order, bi.created_at)
                FROM booking_items bi WHERE bi.booking_id = b.id AND NOT bi.is_addon) AS service_names
        FROM bookings b
        JOIN vendors v ON v.id = b.vendor_id
        JOIN payments p ON p.booking_id = b.id AND p.status = 'paid'
       WHERE b.status = 'pending'
         AND b.respond_by > ${input.from.toISOString()}::timestamptz
         AND b.respond_by <= ${input.to.toISOString()}::timestamptz
         AND NOT EXISTS (SELECT 1 FROM booking_time_proposals tp
                          WHERE tp.booking_id = b.id AND tp.status = 'open')
         AND EXISTS (SELECT 1 FROM push_devices pd
                      WHERE pd.vendor_id = b.vendor_id AND pd.audience = 'garage')
       ORDER BY b.respond_by ASC, b.id ASC
       LIMIT ${input.limit}
    `)
    return Array.from(rows).map((row) => ({
      id: row.id,
      vendorId: row.vendor_id,
      status: row.status,
      bookingType: row.booking_type,
      scheduledAt: toDate(row.scheduled_at)!,
      announcedAt: toDate(row.announced_at)!,
      respondBy: toDate(row.respond_by),
      paymentStatus: row.payment_status,
      hasOpenProposal: row.has_open_proposal === true,
      businessName: row.business_name,
      serviceNames: row.service_names ?? [],
    }))
  },
}

function scopeWhere(scope: { userId: string; audience: PushAudience; vendorId: string | null }) {
  return and(
    eq(pushSubscriptions.userId, scope.userId),
    eq(pushSubscriptions.audience, scope.audience),
    scope.vendorId === null
      ? sql`${pushSubscriptions.vendorId} IS NULL`
      : eq(pushSubscriptions.vendorId, scope.vendorId)
  )
}

function deviceScopeWhere(scope: Scope) {
  return and(
    eq(pushDevices.userId, scope.userId),
    eq(pushDevices.audience, scope.audience),
    scope.vendorId === null ? sql`${pushDevices.vendorId} IS NULL` : eq(pushDevices.vendorId, scope.vendorId)
  )
}
