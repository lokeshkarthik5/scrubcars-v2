/**
 * Monthly plans, sold at the garage only (0091, Partner 1.0.1 P-12). Pure,
 * so every rule is pinned by garage-plans.test.ts.
 *
 * A plan runs for one calendar month in IST, the 1st 00:00 to the next 1st
 * (exclusive), the way the garage counts it ("Dec · 2 of 4 used"). It is
 * sold for this month or the next (selling on the 28th can start January);
 * there is no auto-renew, the garage sells it again.
 *
 * A wash belongs to the month its job is in: a plan wash is used on a job
 * whose time falls inside the plan's month, and never more than the plan's
 * visits. A job on the 31st ticked off on the 1st still counts for the
 * month it was in.
 */
import { istMonth, monthBounds, nextMonth } from './garage-book.js'

export const PLAN_LIMITS = {
  nameMax: 80,
  visitsMax: 31,
  /** ₹1 to ₹1,00,000, in paise. */
  priceMinPaise: 100,
  priceMaxPaise: 10_000_000,
} as const

export const PLAN_PAID_VIA = ['upi', 'cash'] as const
export type PlanPaidVia = (typeof PLAN_PAID_VIA)[number]

/** The months a plan can be sold for now: this IST month and the next. */
export function sellableMonths(now: Date): [string, string] {
  const month = istMonth(now)
  return [month, nextMonth(month)]
}

/** A sale's period, or null for a month that can't be sold now. */
export function planPeriod(month: string, now: Date): { start: Date; end: Date } | null {
  if (!sellableMonths(now).includes(month)) return null
  const bounds = monthBounds(month)
  return bounds ? { start: bounds.start, end: bounds.end } : null
}

export interface SubscriptionFacts {
  periodStart: Date
  periodEnd: Date
  visitsTotal: number
  cancelledAt: Date | null
}

export type RedeemRefusal = 'cancelled' | 'not_started' | 'ended' | 'used_up'

/** Why a plan wash can't be used on a job at `jobAt`, or null when it can. */
export function redeemRefusal(sub: SubscriptionFacts, used: number, jobAt: Date): RedeemRefusal | null {
  if (sub.cancelledAt) return 'cancelled'
  if (jobAt.getTime() < sub.periodStart.getTime()) return 'not_started'
  if (jobAt.getTime() >= sub.periodEnd.getTime()) return 'ended'
  if (used >= sub.visitsTotal) return 'used_up'
  return null
}

/** The words for each refusal, as the apps show them. */
export const REDEEM_REFUSAL_WORDS: Record<RedeemRefusal, string> = {
  cancelled: 'That plan was cancelled.',
  not_started: 'That plan starts later. Pick a job in the plan’s month.',
  ended: 'That plan’s month is over. Sell it again for this month.',
  used_up: 'All the washes on that plan are used.',
}

/** The error code for each refusal (409). */
export const REDEEM_REFUSAL_CODES: Record<RedeemRefusal, string> = {
  cancelled: 'PLAN_CANCELLED',
  not_started: 'PLAN_NOT_STARTED',
  ended: 'PLAN_ENDED',
  used_up: 'PLAN_USED_UP',
}

/** Still running: not cancelled and its month not over. */
export function isLive(sub: Pick<SubscriptionFacts, 'periodEnd' | 'cancelledAt'>, now: Date): boolean {
  return !sub.cancelledAt && sub.periodEnd.getTime() > now.getTime()
}

/** "YYYY-MM" of a period, by its start in IST. */
export function periodMonth(periodStart: Date): string {
  return istMonth(periodStart)
}
