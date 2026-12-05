import { describe, expect, test } from 'bun:test'
import {
  createRingGuard,
  RING_MAX_MINUTES,
  ringDue,
  ringMinutes,
  ringRange,
  type RingCandidate,
} from './booking-ring.js'

const NOW = new Date('2026-10-17T04:00:00Z')
const MIN = 60 * 1000
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs)

const waiting = (extra: Partial<RingCandidate> = {}): RingCandidate => ({
  status: 'pending',
  paymentStatus: 'paid',
  hasOpenProposal: false,
  respondBy: at(20 * MIN),
  scheduledAt: at(3 * 60 * MIN),
  announcedAt: at(-5 * MIN),
  ...extra,
})

describe('ringDue', () => {
  test('a paid booking waiting for its garage, inside its answer window, rings', () => {
    expect(ringDue(waiting(), NOW, 30)).toBe(true)
  })

  test('it stops once answered: accepted, declined, or other times suggested', () => {
    expect(ringDue(waiting({ status: 'confirmed' }), NOW, 30)).toBe(false)
    expect(ringDue(waiting({ status: 'cancelled' }), NOW, 30)).toBe(false)
    expect(ringDue(waiting({ hasOpenProposal: true }), NOW, 30)).toBe(false)
  })

  test('it stops at the deadline, and never rings without one', () => {
    expect(ringDue(waiting({ respondBy: at(1000) }), NOW, 30)).toBe(true)
    expect(ringDue(waiting({ respondBy: NOW }), NOW, 30)).toBe(false)
    expect(ringDue(waiting({ respondBy: at(-MIN) }), NOW, 30)).toBe(false)
    expect(ringDue(waiting({ respondBy: null }), NOW, 30)).toBe(false)
  })

  test('only paid bookings ring (the deadline is a paid booking’s)', () => {
    expect(ringDue(waiting({ paymentStatus: 'pending' }), NOW, 30)).toBe(false)
    expect(ringDue(waiting({ paymentStatus: null }), NOW, 30)).toBe(false)
  })

  test('the new-booking notification is the first ring: nothing again inside its first minute', () => {
    expect(ringDue(waiting({ announcedAt: at(-30_000) }), NOW, 30)).toBe(false)
    expect(ringDue(waiting({ announcedAt: at(-MIN) }), NOW, 30)).toBe(true)
  })

  test('a booking paid while the garage is shut waits quietly for the clock to start', () => {
    // Paid at 10 pm, due 30 minutes after the 9 am opening: far off tonight.
    expect(ringDue(waiting({ respondBy: at(11 * 60 * MIN) }), NOW, 30)).toBe(false)
    // At the opening, 30 minutes are left: it rings.
    expect(ringDue(waiting({ respondBy: at(30 * MIN) }), NOW, 30)).toBe(true)
  })

  test('never more than 30 minutes of ringing, whatever the window', () => {
    expect(ringDue(waiting({ respondBy: at(45 * MIN) }), NOW, 240)).toBe(false)
    expect(ringDue(waiting({ respondBy: at(30 * MIN) }), NOW, 240)).toBe(true)
    // A shorter window rings for that long.
    expect(ringDue(waiting({ respondBy: at(15 * MIN) }), NOW, 10)).toBe(false)
    expect(ringDue(waiting({ respondBy: at(10 * MIN) }), NOW, 10)).toBe(true)
  })

  test('a slot that has started no longer rings', () => {
    expect(ringDue(waiting({ scheduledAt: NOW, respondBy: at(MIN) }), NOW, 30)).toBe(false)
  })
})

describe('the window asked of the database', () => {
  test('deadlines from now to the ring minutes ahead', () => {
    expect(ringRange(NOW, 30)).toEqual({ from: NOW, to: at(30 * MIN) })
    expect(ringRange(NOW, 240)).toEqual({ from: NOW, to: at(RING_MAX_MINUTES * MIN) })
    expect(ringMinutes(5)).toBe(5)
    expect(ringMinutes(0)).toBe(1)
  })

  test('a minute apart over at most 30 minutes is at most 30 rings', () => {
    let rings = 0
    for (let minute = 0; minute <= 240; minute++) {
      if (ringDue(waiting({ respondBy: at(240 * MIN), scheduledAt: at(300 * MIN) }), at(minute * MIN), 240)) rings++
    }
    expect(rings).toBe(RING_MAX_MINUTES)
  })
})

describe('createRingGuard', () => {
  test('one ring per booking per 45 seconds on this server', () => {
    const guard = createRingGuard()
    const t = NOW.getTime()
    expect(guard('a', t)).toBe(true)
    expect(guard('a', t + 10_000)).toBe(false)
    expect(guard('b', t + 10_000)).toBe(true)
    expect(guard('a', t + 45_000)).toBe(true)
  })
})
