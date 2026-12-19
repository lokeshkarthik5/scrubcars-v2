import { AppError } from '../../lib/errors.js'
import { customerRef, istMonth, parseCustomerRef } from '../../lib/garage-book.js'
import {
  REDEEM_REFUSAL_CODES,
  REDEEM_REFUSAL_WORDS,
  isLive,
  periodMonth,
  planPeriod,
  redeemRefusal,
  sellableMonths,
} from '../../lib/garage-plans.js'
import { garageBookRepository as book, type Tx } from './garage-book.repository.js'
import { plansRepository as repo, type PlanRow, type SubscriptionRow } from './garage-book-plans.repository.js'
import type { CreatePlanInput, SellPlanInput, UpdatePlanInput } from './garage-book.validation.js'
import { money, notFound, type Viewer } from './garage-book.viewer.js'

/**
 * Monthly plans, sold at the garage only (0091, Partner 1.0.1 P-12). Rules in
 * lib/garage-plans.ts. Owner seat: the plans, selling one, cancelling a sale.
 * Any seat: a customer's running plans (on their page, prices left out for
 * staff) and using a wash on a job (createJob's `planSubscriptionId`, or
 * redeemOnJob). A Detlio customer can never be sold one.
 *
 * Money: a sale is money the garage took that day (cash or UPI), counted in
 * Garage Book's takings from `created_at` (garage-book.repository.ts
 * takings) and never again; the jobs it pays for record ₹0 with payment
 * 'plan'. A sale made by mistake can be cancelled while no wash is used,
 * which takes it out of the takings.
 */

export function planView(viewer: Viewer, plan: PlanRow) {
  return {
    id: plan.id,
    name: plan.name,
    serviceId: plan.serviceId,
    serviceName: plan.serviceName,
    visitsPerPeriod: plan.visitsPerPeriod,
    pricePaise: money(viewer, plan.pricePaise),
    active: plan.active,
    liveCount: plan.liveCount,
  }
}

export function subscriptionView(viewer: Viewer, sub: SubscriptionRow, now: Date) {
  return {
    id: sub.id,
    planId: sub.planId,
    name: sub.planName,
    customerId: customerRef({ kind: 'own', id: sub.garageCustomerId }),
    /** "YYYY-MM": the IST month it runs for. */
    month: periodMonth(sub.periodStart),
    periodStart: sub.periodStart.toISOString(),
    /** Exclusive: the next month's 1st, 00:00 IST. */
    periodEnd: sub.periodEnd.toISOString(),
    visitsTotal: sub.visitsTotal,
    visitsUsed: sub.used,
    visitsLeft: Math.max(0, sub.visitsTotal - sub.used),
    live: isLive(sub, now),
    pricePaise: money(viewer, sub.pricePaise),
    paidVia: money(viewer, sub.paidVia),
    soldAt: sub.createdAt.toISOString(),
    cancelledAt: sub.cancelledAt?.toISOString() ?? null,
  }
}

/** The garage's service a plan covers: one of its own, or none. */
async function checkService(vendorId: string, serviceId: string | null | undefined) {
  if (!serviceId) return
  const [found] = await book.servicesById(vendorId, [serviceId])
  if (!found) throw new AppError(400, 'That service is not on your price list.', 'UNKNOWN_SERVICE')
}

export const plansService = {
  async list(viewer: Viewer, now = new Date()) {
    const plans = await repo.plans(viewer.vendorId, now)
    return { plans: plans.map((plan) => planView(viewer, plan)), months: sellableMonths(now) }
  },

  async create(viewer: Viewer, input: CreatePlanInput, now = new Date()) {
    await checkService(viewer.vendorId, input.serviceId)
    const { id } = await repo.insertPlan({
      vendorId: viewer.vendorId,
      name: input.name.trim(),
      serviceId: input.serviceId ?? null,
      visitsPerPeriod: input.visitsPerPeriod,
      pricePaise: input.pricePaise,
    })
    return this.one(viewer, id, now)
  },

  /** Editing a plan changes what is sold from now on; sales already made keep their washes and price. */
  async update(viewer: Viewer, planId: string, patch: UpdatePlanInput, now = new Date()) {
    const plan = await repo.plan(viewer.vendorId, planId)
    if (!plan) notFound('Plan')
    if (patch.serviceId !== undefined) await checkService(viewer.vendorId, patch.serviceId)
    await repo.updatePlan(viewer.vendorId, planId, {
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.serviceId !== undefined ? { serviceId: patch.serviceId } : {}),
      ...(patch.visitsPerPeriod !== undefined ? { visitsPerPeriod: patch.visitsPerPeriod } : {}),
      ...(patch.pricePaise !== undefined ? { pricePaise: patch.pricePaise } : {}),
      ...(patch.active !== undefined ? { active: patch.active } : {}),
    })
    return this.one(viewer, planId, now)
  },

  async archive(viewer: Viewer, planId: string) {
    if (!(await repo.archivePlan(viewer.vendorId, planId))) notFound('Plan')
    return { archived: true as const, id: planId }
  },

  async one(viewer: Viewer, planId: string, now: Date) {
    const plan = (await repo.plans(viewer.vendorId, now)).find((row) => row.id === planId)
    if (!plan) notFound('Plan')
    return planView(viewer, plan)
  },

  /**
   * Sells a plan to one of the garage's own customers for this month or the
   * next, paid at the counter. Once per plan, customer and month (a double
   * tap is refused, not sold twice).
   */
  async sell(viewer: Viewer, planId: string, input: SellPlanInput, now = new Date()) {
    const ref = parseCustomerRef(input.customerId) ?? parseCustomerRef(`own:${input.customerId}`)
    if (!ref) notFound()
    if (ref.kind === 'detlio') {
      throw new AppError(400, 'Plans are for your own customers. Detlio customers book on Detlio.', 'PLAN_OWN_CUSTOMERS_ONLY')
    }
    const month = input.month ?? istMonth(now)
    const period = planPeriod(month, now)
    if (!period) throw new AppError(400, 'Sell a plan for this month or next month.', 'PLAN_MONTH_OUT_OF_RANGE')

    const id = await book.transaction(async (tx) => {
      const customer = await book.ownCustomer(viewer.vendorId, ref.id, tx)
      if (!customer) notFound()
      const plan = await repo.plan(viewer.vendorId, planId, tx)
      if (!plan) notFound('Plan')
      if (!plan.active) throw new AppError(409, 'That plan is not on sale. Turn it on first.', 'PLAN_NOT_ON_SALE')
      // One sale per plan, customer and month, checked under the customer's lock.
      await book.lockCustomer(tx, customer.id)
      if (await repo.liveSale(tx, plan.id, customer.id, period.start)) {
        throw new AppError(409, 'They already have this plan for that month.', 'PLAN_ALREADY_SOLD')
      }
      const sold = await repo.insertSubscription(tx, {
        vendorId: viewer.vendorId,
        planId: plan.id,
        garageCustomerId: customer.id,
        periodStart: period.start,
        periodEnd: period.end,
        visitsTotal: plan.visitsPerPeriod,
        pricePaise: plan.pricePaise,
        paidVia: input.paidVia,
        createdBy: viewer.userId,
      })
      return sold.id
    })
    const sub = await repo.subscription(viewer.vendorId, id)
    if (!sub) notFound('Plan')
    return subscriptionView(viewer, sub, now)
  },

  /** Takes back a sale made by mistake: only while no wash on it is used. */
  async cancel(viewer: Viewer, subscriptionId: string, now = new Date()) {
    await book.transaction(async (tx) => {
      const sub = await repo.subscription(viewer.vendorId, subscriptionId, tx, true)
      if (!sub) notFound('Plan')
      if (sub.cancelledAt) return
      if (sub.used > 0) {
        throw new AppError(409, 'A wash on this plan is already used, so it can’t be cancelled.', 'PLAN_IN_USE')
      }
      await repo.cancelSubscription(tx, viewer.vendorId, sub.id, now)
    })
    const sub = await repo.subscription(viewer.vendorId, subscriptionId)
    if (!sub) notFound('Plan')
    return subscriptionView(viewer, sub, now)
  },

  /** An own customer's plans still running, for their page. */
  async forCustomer(viewer: Viewer, customerId: string, now = new Date()) {
    const subs = await repo.liveForCustomer(viewer.vendorId, customerId, now)
    return subs.map((sub) => subscriptionView(viewer, sub, now))
  },

  /** Whether the customer has a plan still running (deleting them is refused then). */
  async hasLive(tx: Tx, vendorId: string, customerId: string, now: Date) {
    return (await repo.liveForCustomer(vendorId, customerId, now, tx)).length > 0
  },

  /**
   * Uses one wash of a plan on a job, in the caller's transaction (after its
   * job locks): the plan must be the job's customer's, running in the job's
   * month, with a wash left. Locks the sale's row first, so two jobs can't
   * take its last wash at once.
   */
  async redeemInTx(
    tx: Tx,
    vendorId: string,
    job: { id: string; garageCustomerId: string; scheduledAt: Date },
    subscriptionId: string
  ) {
    const sub = await repo.subscription(vendorId, subscriptionId, tx, true)
    if (!sub) notFound('Plan')
    if (sub.garageCustomerId !== job.garageCustomerId) {
      throw new AppError(400, 'That plan is another customer’s.', 'PLAN_NOT_THEIRS')
    }
    const refusal = redeemRefusal(sub, sub.used, job.scheduledAt)
    if (refusal) {
      throw new AppError(409, REDEEM_REFUSAL_WORDS[refusal], REDEEM_REFUSAL_CODES[refusal])
    }
    await repo.insertRedemption(tx, sub.id, job.id)
  },

  /**
   * A plan job moved to another time, in the caller's transaction (after its
   * job and customer locks): the sale's row is locked, and the new time must
   * still be in the plan's month (409 PLAN_ENDED / PLAN_NOT_STARTED). The
   * job's own wash is not counted against it.
   */
  async moveInTx(tx: Tx, vendorId: string, subscriptionId: string, scheduledAt: Date) {
    const sub = await repo.subscription(vendorId, subscriptionId, tx, true)
    if (!sub) notFound('Plan')
    const refusal = redeemRefusal(sub, Math.max(0, sub.used - 1), scheduledAt)
    if (refusal) {
      throw new AppError(409, REDEEM_REFUSAL_WORDS[refusal], REDEEM_REFUSAL_CODES[refusal])
    }
  },

  /** Gives a job's plan wash back (the job was cancelled). A no-op for a job with none. */
  async releaseInTx(tx: Tx, jobId: string) {
    await repo.releaseForJob(tx, jobId)
  },
}
