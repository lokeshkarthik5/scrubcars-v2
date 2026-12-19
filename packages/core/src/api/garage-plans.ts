import { apiClient } from './client'
import type { OwnJob } from './garage-book'

/**
 * Monthly plans, sold at the garage only (0091, Partner 1.0.1 P-12), under
 * /vendors/me/book. A plan ("Monthly wash club: 4 Foam washes a month for
 * ₹1,599") is sold to one of the garage's own customers at the counter, cash
 * or UPI taken by the garage, for one calendar month in IST (this month or
 * the next). No auto-renew: sell it again for the next month. Each job can
 * use one wash; a cancelled job gives its wash back.
 *
 * Who may call what:
 *   - owner seat: getPlans, createPlan, updatePlan, archivePlan, sellPlan,
 *     cancelPlanSale (staff get 403)
 *   - any seat: redeemPlan, NewWalkIn.planSubscriptionId (POST /jobs), and a
 *     customer's running plans on BookCustomer.plans (prices left out for staff)
 *
 * Money in paise. A sale counts as money taken that day in Today's `taken`
 * (ownPaise, upiPaise or cashPaise, and plansPaise) and Stats; a plan job
 * records ₹0 with payment 'plan'.
 */

export type PlanPaidVia = 'upi' | 'cash'

export interface GaragePlan {
  id: string
  name: string
  /** The garage's own service it covers, if linked. */
  serviceId: string | null
  serviceName: string | null
  /** Washes a month, 1–31. */
  visitsPerPeriod: number
  /** Owner only. */
  pricePaise?: number
  /** On sale now. An archived plan is not listed at all. */
  active: boolean
  /** Sales of it still running. */
  liveCount: number
}

export interface GaragePlans {
  plans: GaragePlan[]
  /** The months a plan can be sold for now, "YYYY-MM": [this month, next month] (IST). */
  months: [string, string]
}

/** One sale of a plan to a customer, for one month. */
export interface PlanSale {
  id: string
  planId: string
  name: string
  /** "own:<uuid>" */
  customerId: string
  /** "YYYY-MM", the IST month it runs for ("Dec"). */
  month: string
  periodStart: string
  /** Exclusive: the next month's 1st, 00:00 IST. */
  periodEnd: string
  visitsTotal: number
  visitsUsed: number
  visitsLeft: number
  /** Not cancelled and its month not over. */
  live: boolean
  /** Owner only. */
  pricePaise?: number
  /** Owner only. */
  paidVia?: PlanPaidVia
  soldAt: string
  cancelledAt: string | null
}

export interface NewPlan {
  name: string
  serviceId?: string | null
  visitsPerPeriod: number
  /** ₹1 to ₹1,00,000, in paise. */
  pricePaise: number
}

export type PlanPatch = Partial<NewPlan & { active: boolean }>

const BASE = '/vendors/me/book'
const json = (body: unknown) => ({ body: JSON.stringify(body) })

/** GET /plans (owner): the garage's plans, archived ones left out. */
export function getPlans(): Promise<GaragePlans> {
  return apiClient(`${BASE}/plans`)
}

/** POST /plans (owner). 400 UNKNOWN_SERVICE for a service not on the garage's list. */
export function createPlan(input: NewPlan): Promise<GaragePlan> {
  return apiClient(`${BASE}/plans`, { method: 'POST', ...json(input) })
}

/** PATCH /plans/:id (owner). Changes what is sold from now on; sales already made keep theirs. `active: false` takes it off sale. */
export function updatePlan(id: string, patch: PlanPatch): Promise<GaragePlan> {
  return apiClient(`${BASE}/plans/${id}`, { method: 'PATCH', ...json(patch) })
}

/** DELETE /plans/:id (owner): archives it (off sale, out of the list). Sales already made keep running. */
export function archivePlan(id: string): Promise<{ archived: true; id: string }> {
  return apiClient(`${BASE}/plans/${id}`, { method: 'DELETE' })
}

/**
 * POST /plans/:id/sell (owner): sells it to an own customer, paid at the
 * counter. `month` "YYYY-MM" is this month (the default) or the next.
 * Refused: 400 PLAN_OWN_CUSTOMERS_ONLY (a Detlio customer), 400
 * PLAN_MONTH_OUT_OF_RANGE, 409 PLAN_NOT_ON_SALE, 409 PLAN_ALREADY_SOLD (the
 * same plan, customer and month: a double tap sells once).
 */
export function sellPlan(planId: string, input: { customerId: string; paidVia: PlanPaidVia; month?: string }): Promise<PlanSale> {
  return apiClient(`${BASE}/plans/${planId}/sell`, { method: 'POST', ...json(input) })
}

/** POST /plan-sales/:id/cancel (owner): takes back a sale made by mistake. 409 PLAN_IN_USE once a wash is used. */
export function cancelPlanSale(saleId: string): Promise<PlanSale> {
  return apiClient(`${BASE}/plan-sales/${saleId}/cancel`, { method: 'POST' })
}

/**
 * PUT /jobs/:id/plan (any seat): uses one wash of a plan on an open job
 * (booked or in progress). The job comes back paid by 'plan' at ₹0. The same
 * plan again is a no-op. Refused: 400 JOB_SETTLED (done or cancelled), 409
 * JOB_ON_PLAN (another plan), plus sellPlan's wash refusals (PLAN_USED_UP,
 * PLAN_ENDED, PLAN_NOT_STARTED, PLAN_CANCELLED, PLAN_NOT_THEIRS). To give a
 * wash back, cancel the job.
 */
export function redeemPlan(jobId: string, subscriptionId: string): Promise<OwnJob> {
  return apiClient(`${BASE}/jobs/${jobId}/plan`, { method: 'PUT', ...json({ subscriptionId }) })
}
