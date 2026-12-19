import { describe, expect, test } from 'bun:test'
import { isLive, periodMonth, planPeriod, redeemRefusal, sellableMonths } from './garage-plans.js'

// 20 Dec 2026, 10:00 IST.
const NOW = new Date('2026-12-20T04:30:00Z')
const dec = { start: new Date('2026-12-01T00:00:00+05:30'), end: new Date('2027-01-01T00:00:00+05:30') }
const sub = (overrides: Partial<{ cancelledAt: Date | null; visitsTotal: number }> = {}) => ({
  periodStart: dec.start,
  periodEnd: dec.end,
  visitsTotal: 4,
  cancelledAt: null,
  ...overrides,
})

describe('the plan month', () => {
  test('sold for this IST month or the next, across the year end', () => {
    expect(sellableMonths(NOW)).toEqual(['2026-12', '2027-01'])
  })

  test('a period is the IST calendar month, 1st 00:00 to the next 1st', () => {
    expect(planPeriod('2026-12', NOW)).toEqual(dec)
    expect(planPeriod('2027-01', NOW)?.end).toEqual(new Date('2027-02-01T00:00:00+05:30'))
  })

  test('last month, or two months ahead, cannot be sold', () => {
    expect(planPeriod('2026-11', NOW)).toBeNull()
    expect(planPeriod('2027-02', NOW)).toBeNull()
  })

  test('late on the 31st in IST is already the next month', () => {
    // 31 Dec 19:00 UTC is 1 Jan 00:30 IST.
    expect(sellableMonths(new Date('2026-12-31T19:00:00Z'))).toEqual(['2027-01', '2027-02'])
    expect(periodMonth(dec.start)).toBe('2026-12')
  })
})

describe('using a wash', () => {
  test('a job inside the month with a wash left is fine', () => {
    expect(redeemRefusal(sub(), 3, NOW)).toBeNull()
  })

  test('never more than the plan’s washes', () => {
    expect(redeemRefusal(sub(), 4, NOW)).toBe('used_up')
    expect(redeemRefusal(sub({ visitsTotal: 1 }), 1, NOW)).toBe('used_up')
  })

  test('a job after the month ends, even by a minute, is refused', () => {
    expect(redeemRefusal(sub(), 0, dec.end)).toBe('ended')
    expect(redeemRefusal(sub(), 0, new Date(dec.end.getTime() - 60_000))).toBeNull()
  })

  test('a job before the month starts is refused', () => {
    expect(redeemRefusal(sub(), 0, new Date(dec.start.getTime() - 1))).toBe('not_started')
  })

  test('a cancelled sale is refused first', () => {
    expect(redeemRefusal(sub({ cancelledAt: NOW }), 0, NOW)).toBe('cancelled')
  })

  test('live: not cancelled and the month not over', () => {
    expect(isLive(sub(), NOW)).toBe(true)
    expect(isLive(sub(), dec.end)).toBe(false)
    expect(isLive(sub({ cancelledAt: NOW }), NOW)).toBe(false)
  })
})
