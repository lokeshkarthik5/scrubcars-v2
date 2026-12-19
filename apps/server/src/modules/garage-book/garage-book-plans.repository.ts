import { and, eq, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { garagePlanRedemptions, garagePlanSubscriptions, garagePlans } from '../../db/schema.js'
import { at, num, type Tx } from './garage-book.repository.js'

/**
 * Monthly plans' reads and writes (0091, P-12). Every read is scoped to the
 * garage resolveTenant produced. A subscription is locked FOR UPDATE before
 * a wash is used on it, after Garage Book's job locks (AGENTS.md lock order).
 */

export interface PlanRow {
  id: string
  name: string
  serviceId: string | null
  serviceName: string | null
  visitsPerPeriod: number
  pricePaise: number
  active: boolean
  createdAt: Date
  /** Sales still running (not cancelled, month not over). */
  liveCount: number
}

export interface SubscriptionRow {
  id: string
  planId: string
  planName: string
  serviceId: string | null
  garageCustomerId: string
  periodStart: Date
  periodEnd: Date
  visitsTotal: number
  pricePaise: number
  paidVia: 'upi' | 'cash'
  createdAt: Date
  cancelledAt: Date | null
  used: number
}

type RawSubscription = {
  id: string
  plan_id: string
  plan_name: string
  service_id: string | null
  garage_customer_id: string
  period_start: Date | string
  period_end: Date | string
  visits_total: number | string
  price_paise: number | string
  paid_via: 'upi' | 'cash'
  created_at: Date | string
  cancelled_at: Date | string | null
  used: number | string
}

const SUBSCRIPTION_COLUMNS = sql`
  s.id, s.plan_id, p.name AS plan_name, p.service_id, s.garage_customer_id, s.period_start, s.period_end,
  s.visits_total, s.price_paise, s.paid_via, s.created_at, s.cancelled_at,
  (SELECT count(*) FROM garage_plan_redemptions r WHERE r.subscription_id = s.id) AS used`

function toSubscription(row: RawSubscription): SubscriptionRow {
  return {
    id: row.id,
    planId: row.plan_id,
    planName: row.plan_name,
    serviceId: row.service_id,
    garageCustomerId: row.garage_customer_id,
    periodStart: at(row.period_start)!,
    periodEnd: at(row.period_end)!,
    visitsTotal: num(row.visits_total),
    pricePaise: num(row.price_paise),
    paidVia: row.paid_via,
    createdAt: at(row.created_at)!,
    cancelledAt: at(row.cancelled_at),
    used: num(row.used),
  }
}

export const plansRepository = {
  async plans(vendorId: string, now: Date): Promise<PlanRow[]> {
    const rows = await db.execute<{
      id: string
      name: string
      service_id: string | null
      service_name: string | null
      visits_per_period: number | string
      price_paise: number | string
      active: boolean
      created_at: Date | string
      live_count: number | string
    }>(sql`
      SELECT p.id, p.name, p.service_id, sv.name AS service_name, p.visits_per_period, p.price_paise, p.active, p.created_at,
             (SELECT count(*) FROM garage_plan_subscriptions s
               WHERE s.plan_id = p.id AND s.cancelled_at IS NULL AND s.period_end > ${now.toISOString()}::timestamptz) AS live_count
        FROM garage_plans p
        LEFT JOIN services sv ON sv.id = p.service_id
       WHERE p.vendor_id = ${vendorId} AND p.deleted_at IS NULL
       ORDER BY p.active DESC, p.created_at
    `)
    return Array.from(rows).map((row) => ({
      id: row.id,
      name: row.name,
      serviceId: row.service_id,
      serviceName: row.service_name,
      visitsPerPeriod: num(row.visits_per_period),
      pricePaise: num(row.price_paise),
      active: Boolean(row.active),
      createdAt: at(row.created_at)!,
      liveCount: num(row.live_count),
    }))
  },

  async plan(vendorId: string, planId: string, executor: Tx | typeof db = db) {
    const [row] = await executor
      .select()
      .from(garagePlans)
      .where(and(eq(garagePlans.vendorId, vendorId), eq(garagePlans.id, planId), sql`${garagePlans.deletedAt} is null`))
      .limit(1)
    return row ?? null
  },

  async insertPlan(data: { vendorId: string; name: string; serviceId: string | null; visitsPerPeriod: number; pricePaise: number }) {
    const [row] = await db.insert(garagePlans).values(data).returning({ id: garagePlans.id })
    return row!
  },

  async updatePlan(
    vendorId: string,
    planId: string,
    data: Partial<{ name: string; serviceId: string | null; visitsPerPeriod: number; pricePaise: number; active: boolean }>
  ) {
    await db
      .update(garagePlans)
      .set({ ...data, updatedAt: new Date() })
      .where(and(eq(garagePlans.vendorId, vendorId), eq(garagePlans.id, planId), sql`${garagePlans.deletedAt} is null`))
  },

  /** Archived: off sale and out of the list. What was sold keeps running. */
  async archivePlan(vendorId: string, planId: string) {
    const rows = await db
      .update(garagePlans)
      .set({ active: false, deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(garagePlans.vendorId, vendorId), eq(garagePlans.id, planId), sql`${garagePlans.deletedAt} is null`))
      .returning({ id: garagePlans.id })
    return rows.length > 0
  },

  async insertSubscription(
    tx: Tx,
    data: {
      vendorId: string
      planId: string
      garageCustomerId: string
      periodStart: Date
      periodEnd: Date
      visitsTotal: number
      pricePaise: number
      paidVia: 'upi' | 'cash'
      createdBy: string | null
    }
  ) {
    const [row] = await tx.insert(garagePlanSubscriptions).values(data).returning({ id: garagePlanSubscriptions.id })
    return row!
  },

  /** One sale with its washes used. `lock`: FOR UPDATE, before a wash is used or it is cancelled. */
  async subscription(vendorId: string, id: string, executor: Tx | typeof db = db, lock = false): Promise<SubscriptionRow | null> {
    if (lock) {
      await executor.execute(sql`
        SELECT id FROM garage_plan_subscriptions WHERE id = ${id} AND vendor_id = ${vendorId} FOR UPDATE`)
    }
    const rows = await executor.execute<RawSubscription>(sql`
      SELECT ${SUBSCRIPTION_COLUMNS}
        FROM garage_plan_subscriptions s JOIN garage_plans p ON p.id = s.plan_id
       WHERE s.id = ${id} AND s.vendor_id = ${vendorId}
    `)
    const row = Array.from(rows)[0]
    return row ? toSubscription(row) : null
  },

  /** A customer's sales still running (not cancelled, month not over), soonest ending first. */
  async liveForCustomer(vendorId: string, customerId: string, now: Date, executor: Tx | typeof db = db): Promise<SubscriptionRow[]> {
    const rows = await executor.execute<RawSubscription>(sql`
      SELECT ${SUBSCRIPTION_COLUMNS}
        FROM garage_plan_subscriptions s JOIN garage_plans p ON p.id = s.plan_id
       WHERE s.vendor_id = ${vendorId} AND s.garage_customer_id = ${customerId}
         AND s.cancelled_at IS NULL AND s.period_end > ${now.toISOString()}::timestamptz
       ORDER BY s.period_start, s.created_at
    `)
    return Array.from(rows).map(toSubscription)
  },

  /** A live sale of this plan to this customer for the month starting then. */
  async liveSale(tx: Tx, planId: string, customerId: string, periodStart: Date) {
    const rows = await tx.execute<{ id: string }>(sql`
      SELECT id FROM garage_plan_subscriptions
       WHERE plan_id = ${planId} AND garage_customer_id = ${customerId}
         AND period_start = ${periodStart.toISOString()}::timestamptz AND cancelled_at IS NULL
       LIMIT 1
    `)
    return Array.from(rows)[0] ?? null
  },

  async cancelSubscription(tx: Tx, vendorId: string, id: string, now: Date) {
    await tx
      .update(garagePlanSubscriptions)
      .set({ cancelledAt: now, updatedAt: now })
      .where(and(eq(garagePlanSubscriptions.vendorId, vendorId), eq(garagePlanSubscriptions.id, id)))
  },

  async insertRedemption(tx: Tx, subscriptionId: string, garageJobId: string) {
    await tx.insert(garagePlanRedemptions).values({ subscriptionId, garageJobId })
  },

  /** Gives a job's plan wash back (it was cancelled). */
  async releaseForJob(tx: Tx, garageJobId: string) {
    await tx.delete(garagePlanRedemptions).where(eq(garagePlanRedemptions.garageJobId, garageJobId))
  },
}
