import { describe, expect, test } from 'bun:test';
import { ApiError } from '@repo/core/api/client';
import type { PlanSale } from '@repo/core/api/garage-plans';

import { canCancelSale, planEndDay, planError, planForJob, planFormService, planInput, planLine, planSavings, planUseLine, sellMonthWord } from './plans-view';

// December 2026 in IST: 1 Dec 00:00 IST is 30 Nov 18:30 UTC.
const DEC = { periodStart: '2026-11-30T18:30:00.000Z', periodEnd: '2026-12-31T18:30:00.000Z', month: '2026-12' };
const JAN = { periodStart: '2026-12-31T18:30:00.000Z', periodEnd: '2027-01-31T18:30:00.000Z', month: '2027-01' };

const sale = (over: Partial<PlanSale> = {}): PlanSale => ({
  id: 's1',
  planId: 'p1',
  name: 'Monthly wash club',
  customerId: 'own:c1',
  ...DEC,
  visitsTotal: 4,
  visitsUsed: 2,
  visitsLeft: 2,
  live: true,
  soldAt: '2026-12-02T05:00:00.000Z',
  cancelledAt: null,
  ...over,
});

describe("a plan's words", () => {
  test('the list line, with the price for the owner only', () => {
    expect(planLine({ visitsPerPeriod: 4, serviceName: 'Foam wash', pricePaise: 159_900 })).toBe('4 × Foam wash · ₹1,599 a month');
    expect(planLine({ visitsPerPeriod: 1, serviceName: null, pricePaise: 49_900 })).toBe('1 wash · ₹499 a month');
    expect(planLine({ visitsPerPeriod: 8, serviceName: null })).toBe('8 washes');
  });

  test('2 of 4 used, ending on the last day of its month in India', () => {
    expect(planEndDay(sale())).toBe('31 Dec');
    expect(planUseLine(sale())).toBe('2 of 4 used · ends 31 Dec');
    expect(planEndDay(sale(JAN))).toBe('31 Jan');
  });

  test('this month or the next', () => {
    expect(sellMonthWord('2026-12', ['2026-12', '2027-01'])).toBe('This month');
    expect(sellMonthWord('2027-01', ['2026-12', '2027-01'])).toBe('Next month');
  });
});

describe('what the customer saves', () => {
  test('4 Foam washes at ₹499 for ₹1,599: ₹397 a month, 20%', () => {
    expect(planSavings(4, 49_900, 159_900)).toEqual({ savePaise: 39_700, percent: 20 });
  });
  test('nothing to say with no service, no price, or no saving', () => {
    expect(planSavings(4, null, 159_900)).toBeNull();
    expect(planSavings(4, 49_900, null)).toBeNull();
    expect(planSavings(2, 49_900, 99_800)).toBeNull();
  });
});

describe('the New monthly plan form', () => {
  const form = { name: ' Monthly wash club ', serviceId: 'svc1', visits: '4', price: '1599' };
  test('sends trimmed words, whole washes and paise', () => {
    expect(planInput(form)).toEqual({ name: 'Monthly wash club', serviceId: 'svc1', visitsPerPeriod: 4, pricePaise: 159_900 });
    expect(planInput({ ...form, serviceId: null })?.serviceId).toBeNull();
  });
  test('waits for a name, 1–31 washes and ₹1 to ₹1,00,000', () => {
    expect(planInput({ ...form, name: '  ' })).toBeNull();
    expect(planInput({ ...form, name: 'x'.repeat(81) })).toBeNull();
    for (const visits of ['0', '32', '2.5', '', 'four']) expect(planInput({ ...form, visits })).toBeNull();
    for (const price of ['0', '0.5', '100001', '']) expect(planInput({ ...form, price })).toBeNull();
    expect(planInput({ ...form, visits: '31', price: '100000' })?.pricePaise).toBe(10_000_000);
  });
});

describe('the plan a job can use a wash from', () => {
  const job = '2026-12-19T05:00:00.000Z';
  test('running, a wash left, and the job inside its month', () => {
    expect(planForJob([sale()], job)?.id).toBe('s1');
    expect(planForJob([sale({ visitsLeft: 0, visitsUsed: 4 })], job)).toBeNull();
    expect(planForJob([sale({ live: false })], job)).toBeNull();
    expect(planForJob([sale({ cancelledAt: '2026-12-03T00:00:00.000Z' })], job)).toBeNull();
    // Next month's plan can't pay for today's job.
    expect(planForJob([sale(JAN)], job)).toBeNull();
    expect(planForJob([sale(JAN)], '2027-01-02T05:00:00.000Z')?.month).toBe('2027-01');
    expect(planForJob(undefined, job)).toBeNull();
  });
  test('the month runs on India’s clock: 11 pm on 31 Dec is still December', () => {
    expect(planForJob([sale()], '2026-12-31T17:30:00.000Z')?.id).toBe('s1');
    expect(planForJob([sale()], '2026-12-31T18:30:00.000Z')).toBeNull();
  });
  test('the one ending soonest first', () => {
    const later = sale({ id: 's2', ...JAN, periodStart: DEC.periodStart });
    expect(planForJob([later, sale()], job)?.id).toBe('s1');
  });
});

describe('cancelling a sale and the refusals', () => {
  test('until a wash is used', () => {
    expect(canCancelSale(sale({ visitsUsed: 0 }))).toBe(true);
    expect(canCancelSale(sale())).toBe(false);
    expect(canCancelSale(sale({ visitsUsed: 0, live: false }))).toBe(false);
  });
  test('each refusal in plain words, anything else as the API said', () => {
    expect(planError(new ApiError(409, 'x', 'PLAN_USED_UP'), 'f')).toBe('All the washes on that plan are used.');
    expect(planError(new ApiError(409, 'x', 'PLAN_ALREADY_SOLD'), 'f')).toBe('They already have this plan for that month.');
    expect(planError(new ApiError(500, 'Something broke.', 'X'), 'f')).toBe('Something broke.');
    expect(planError(new TypeError('Network request failed'), 'Try again.')).toBe('Try again.');
  });
});

describe('a plan whose service was deleted (review fix)', () => {
  test('counts as Any wash while it is still the one chosen, and says so', () => {
    expect(planFormService('svc-gone', 'svc-gone', ['svc-a'])).toEqual({ serviceId: null, gone: true });
  });

  test('another service picked after that is kept', () => {
    expect(planFormService('svc-gone', 'svc-a', ['svc-a'])).toEqual({ serviceId: 'svc-a', gone: true });
  });

  test('a service still there, a new plan, or services still loading: as chosen', () => {
    expect(planFormService('svc-a', 'svc-a', ['svc-a'])).toEqual({ serviceId: 'svc-a', gone: false });
    expect(planFormService(null, null, ['svc-a'])).toEqual({ serviceId: null, gone: false });
    expect(planFormService(undefined, 'svc-a', ['svc-a'])).toEqual({ serviceId: 'svc-a', gone: false });
    expect(planFormService('svc-gone', 'svc-gone', undefined)).toEqual({ serviceId: 'svc-gone', gone: false });
  });
});
