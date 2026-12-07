import { describe, expect, it } from 'bun:test'
import { createSoonestCache, rankBySoonest, SOONEST_DAYS } from './soonest.js'
import { nextFreeTimes, nextFreeWindow, type GarageWeek, type NextFree } from './next-free.js'

const at = (iso: string): NextFree => ({ day: 'today', times: [iso] })

describe('rankBySoonest', () => {
  it('orders by the first free time, soonest first', () => {
    const ranked = rankBySoonest(
      [
        { id: 'late', distanceM: 100 },
        { id: 'early', distanceM: 900 },
        { id: 'middle', distanceM: 500 },
      ],
      new Map([
        ['late', at('2026-11-10T03:30:00.000Z')],
        ['early', at('2026-11-09T05:30:00.000Z')],
        ['middle', at('2026-11-09T09:00:00.000Z')],
      ])
    )
    expect(ranked.map((row) => row.id)).toEqual(['early', 'middle', 'late'])
  })

  it('on the same time, the nearer garage first, and one with no distance after', () => {
    const same = at('2026-11-09T05:30:00.000Z')
    const ranked = rankBySoonest(
      [
        { id: 'unpinned', distanceM: null },
        { id: 'far', distanceM: 4000 },
        { id: 'near', distanceM: 1200 },
      ],
      new Map([
        ['unpinned', same],
        ['far', same],
        ['near', same],
      ])
    )
    expect(ranked.map((row) => row.id)).toEqual(['near', 'far', 'unpinned'])
  })

  it('a garage with no time goes last, in the order it came in', () => {
    const ranked = rankBySoonest(
      [
        { id: 'none-a', distanceM: 50 },
        { id: 'free', distanceM: 9000 },
        { id: 'none-b', distanceM: 50 },
        { id: 'missing', distanceM: 10 },
      ],
      new Map<string, NextFree | null>([
        ['none-a', null],
        ['free', at('2026-11-20T05:30:00.000Z')],
        ['none-b', null],
        // Not asked about at all (not in the map): the same as no time.
      ])
    )
    expect(ranked.map((row) => row.id)).toEqual(['free', 'missing', 'none-a', 'none-b'])
  })

  it('does not change the list it was given', () => {
    const candidates = [
      { id: 'b', distanceM: 2 },
      { id: 'a', distanceM: 1 },
    ]
    rankBySoonest(candidates, new Map())
    expect(candidates.map((row) => row.id)).toEqual(['b', 'a'])
  })
})

describe('the two-week horizon', () => {
  // Monday 9 November 2026, 10:00 IST.
  const MON_10AM = Date.parse('2026-11-09T04:30:00.000Z')
  const open = Array.from({ length: 7 }, (_, dayOfWeek) => ({
    dayOfWeek,
    openTime: '09:00:00',
    closeTime: '18:00:00',
    isClosed: false,
  }))
  // On holiday for its first ten days: Thursday 19 November is its first.
  const away: GarageWeek = {
    pausedAt: null,
    slotIntervalMins: 30,
    bays: 1,
    jobsPerDay: null,
    hours: open,
    closures: new Set(Array.from({ length: 10 }, (_, i) => `2026-11-${String(9 + i).padStart(2, '0')}`)),
    busy: [],
  }
  const job = { durationMins: 60, bookingType: 'dropin' as const }

  it('"Next free" (a week) finds nothing; the sort (two weeks) finds the day', () => {
    expect(nextFreeTimes(away, job, MON_10AM)).toBeNull()
    const free = nextFreeTimes(away, job, MON_10AM, SOONEST_DAYS)
    expect(free?.day).toBe('2026-11-19')
    expect(free?.times[0]).toBe(new Date('2026-11-19T09:00:00+05:30').toISOString())
  })

  it('reads the bookings over the whole two weeks', () => {
    const window = nextFreeWindow(MON_10AM, SOONEST_DAYS)
    expect(window.first).toBe('2026-11-09')
    expect(window.last).toBe('2026-11-22')
  })
})

describe('createSoonestCache', () => {
  it('keeps a ranking for its minute, then forgets it', () => {
    const cache = createSoonestCache<string>(60_000)
    cache.set('q', 'ranking', 0)
    expect(cache.get('q', 59_999)).toBe('ranking')
    expect(cache.get('q', 60_000)).toBeUndefined()
    expect(cache.size).toBe(0)
  })

  it('holds at most its size, dropping the oldest', () => {
    const cache = createSoonestCache<number>(60_000, 2)
    cache.set('a', 1, 0)
    cache.set('b', 2, 1)
    cache.set('c', 3, 2)
    expect(cache.get('a', 3)).toBeUndefined()
    expect(cache.get('b', 3)).toBe(2)
    expect(cache.get('c', 3)).toBe(3)
  })
})
