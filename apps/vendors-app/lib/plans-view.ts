import { ApiError } from '@repo/core/api/client';
import type { GaragePlan, PlanSale } from '@repo/core/api/garage-plans';
import { istDateKey, rupees } from '@repo/core/garage-book';
import { msg, t, tn } from '@repo/core/i18n';

import { errorText } from './error-text';
import { dayMonth, monthShort, rupeesToPaise } from './garage-book-2';

/**
 * Monthly plans in the garage app (0091, Partner 1.0.1 P-12), as pure rules so each is a
 * test: a plan's line, what the customer saves, the form's checks, which running plan a
 * job can use a wash from, and the API's refusals in plain words. Money in paise.
 */

/** The API's limits (apps/server/src/lib/garage-plans.ts PLAN_LIMITS). */
export const PLAN_FORM_LIMITS = { nameMax: 80, visitsMax: 31, priceMaxRupees: 100_000 } as const;

/** "4 × Foam wash · ₹1,599 a month" (the price for the owner only), or "4 washes · …" with no service. */
export function planLine(plan: Pick<GaragePlan, 'visitsPerPeriod' | 'serviceName' | 'pricePaise'>): string {
  const what = plan.serviceName
    ? t('{count} × {service}', { count: plan.visitsPerPeriod, service: plan.serviceName })
    : tn(plan.visitsPerPeriod, '{count} wash', '{count} washes');
  const price = rupees(plan.pricePaise);
  return price ? `${what} · ${t('{amount} a month', { amount: price })}` : what;
}

/** "Customer saves ₹397 a month (20%)": against the linked service's price, or null when it saves nothing. */
export function planSavings(visits: number, servicePricePaise: number | null | undefined, pricePaise: number | null): { savePaise: number; percent: number } | null {
  if (!servicePricePaise || pricePaise === null || !(visits > 0)) return null;
  const full = servicePricePaise * visits;
  const save = full - pricePaise;
  if (save <= 0) return null;
  return { savePaise: save, percent: Math.round((save / full) * 100) };
}

export interface PlanForm {
  name: string;
  serviceId: string | null;
  visits: string;
  price: string;
}

/** Washes a month as typed: a whole number 1–31, else null. */
export function planVisits(text: string): number | null {
  if (!/^\d{1,2}$/.test(text.trim())) return null;
  const n = Number(text.trim());
  return n >= 1 && n <= PLAN_FORM_LIMITS.visitsMax ? n : null;
}

/** What to send for the form, or null while something is missing or out of range. */
export function planInput(form: PlanForm): { name: string; serviceId: string | null; visitsPerPeriod: number; pricePaise: number } | null {
  const name = form.name.trim();
  const visits = planVisits(form.visits);
  const price = rupeesToPaise(form.price, PLAN_FORM_LIMITS.priceMaxRupees);
  if (!name || name.length > PLAN_FORM_LIMITS.nameMax || visits === null || price === null) return null;
  return { name, serviceId: form.serviceId, visitsPerPeriod: visits, pricePaise: price };
}

/**
 * The service the plan form works with (review fix). A plan whose service was deleted can't
 * be saved with that id (the API says UNKNOWN_SERVICE), so while it is still the one chosen
 * it counts as "Any wash" (null), and `gone` tells the form to say so. `serviceIds` is the
 * garage's services, undefined while they load (nothing is decided then).
 */
export function planFormService(planServiceId: string | null | undefined, chosen: string | null, serviceIds: readonly string[] | undefined): { serviceId: string | null; gone: boolean } {
  const gone = Boolean(planServiceId) && serviceIds !== undefined && !serviceIds.includes(planServiceId as string);
  return { serviceId: gone && chosen === planServiceId ? null : chosen, gone };
}

/** The last day of a sale's month ("31 Dec"): its end is the next month's 1st, 00:00 IST. */
export function planEndDay(sale: Pick<PlanSale, 'periodEnd'>): string {
  return dayMonth(istDateKey(new Date(Date.parse(sale.periodEnd) - 1)));
}

/** "2 of 4 used · ends 31 Dec". */
export function planUseLine(sale: Pick<PlanSale, 'visitsUsed' | 'visitsTotal' | 'periodEnd'>): string {
  return t('{used} of {total} used · ends {date}', { used: sale.visitsUsed, total: sale.visitsTotal, date: planEndDay(sale) });
}

/** The month chip on a plan card: "Dec". */
export function planMonth(sale: Pick<PlanSale, 'month'>): string {
  return monthShort(sale.month);
}

/** A sale made by mistake can be taken back until a wash on it is used (the API says PLAN_IN_USE after). */
export function canCancelSale(sale: Pick<PlanSale, 'live' | 'visitsUsed' | 'cancelledAt'>): boolean {
  return sale.live && sale.cancelledAt === null && sale.visitsUsed === 0;
}

/**
 * The plan a job at `at` can use a wash from: running, a wash left, and the job inside the
 * plan's month (the API's rule), the one ending soonest first. Null when there is none.
 */
export function planForJob(plans: readonly PlanSale[] | undefined, at: string | Date): PlanSale | null {
  if (!plans) return null;
  const when = typeof at === 'string' ? Date.parse(at) : at.getTime();
  if (!Number.isFinite(when)) return null;
  const fits = plans.filter(
    (sale) => sale.live && sale.cancelledAt === null && sale.visitsLeft > 0 && Date.parse(sale.periodStart) <= when && when < Date.parse(sale.periodEnd)
  );
  fits.sort((a, b) => Date.parse(a.periodEnd) - Date.parse(b.periodEnd));
  return fits[0] ?? null;
}

/** "This month" or "Next month" for one of GaragePlans.months. */
export function sellMonthWord(month: string, months: readonly [string, string]): string {
  return month === months[1] ? t('Next month') : t('This month');
}

/** The API's plan refusals (0091), in the apps' words. */
const PLAN_ERRORS: Record<string, string> = {
  PLAN_USED_UP: msg('All the washes on that plan are used.'),
  PLAN_ENDED: msg('That plan’s month is over. Sell it again for this month.'),
  PLAN_NOT_STARTED: msg('That plan starts later. Pick a job in the plan’s month.'),
  PLAN_CANCELLED: msg('That plan was cancelled.'),
  PLAN_NOT_THEIRS: msg('That plan is another customer’s.'),
  PLAN_ALREADY_SOLD: msg('They already have this plan for that month.'),
  PLAN_IN_USE: msg('A wash on this plan is already used, so it can’t be cancelled.'),
  PLAN_NOT_ON_SALE: msg('That plan is not on sale any more.'),
  PLAN_OWN_CUSTOMERS_ONLY: msg('Plans are for your own customers. Detlio customers book on Detlio.'),
  JOB_ON_PLAN: msg('This job is already paid with a plan.'),
  JOB_SETTLED: msg('This job is finished, so its payment can’t change.'),
  UNKNOWN_SERVICE: msg('That service is not on your price list any more.'),
};

/** Why a plan action didn't work, in plain words. */
export function planError(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.code && PLAN_ERRORS[error.code]) return t(PLAN_ERRORS[error.code]!);
  return errorText(error, fallback);
}
