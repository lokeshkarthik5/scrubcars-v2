/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';
import type { Booking } from '@repo/core/types';

import { isRingPush, ringQueue, shouldRing } from './booking-ring-rules';

// Mon 19 Oct 2026, 10:12 am in India.
const NOW = Date.parse('2026-10-19T04:42:00Z');
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const iso = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();
const NONE = new Set<string>();

function job(overrides: Partial<Booking> = {}): Booking {
  return {
    id: 'b1',
    status: 'pending',
    bookingType: 'dropin',
    scheduledAtIso: iso(3 * HOUR),
    paymentStatus: 'paid',
    timeProposal: null,
    canSuggestTimes: true,
    responseDeadline: { respondBy: iso(20 * MIN), enforced: true, windowMins: 30 },
    ...overrides,
  } as Booking;
}

const ids = (list: Booking[]) => list.map((b) => b.id);

describe('ringQueue', () => {
  test('a new booking waiting for an answer rings', () => {
    expect(ids(ringQueue([job()], NOW, NONE))).toEqual(['b1']);
  });

  test('several ring one after another, the oldest deadline first', () => {
    const list = [
      job({ id: 'late', responseDeadline: { respondBy: iso(25 * MIN), enforced: true, windowMins: 30 } }),
      job({ id: 'soon', responseDeadline: { respondBy: iso(5 * MIN), enforced: true, windowMins: 30 } }),
      // No deadline (an older or pay-later booking): due by its slot.
      job({ id: 'slot', responseDeadline: null, scheduledAtIso: iso(15 * MIN) }),
    ];
    expect(ids(ringQueue(list, NOW, NONE))).toEqual(['soon', 'slot', 'late']);
  });

  test('an answered booking stops: accepted, declined, or other times suggested', () => {
    expect(ringQueue([job({ status: 'confirmed' })], NOW, NONE)).toEqual([]);
    expect(ringQueue([job({ status: 'cancelled' })], NOW, NONE)).toEqual([]);
    const suggested = job({ timeProposal: { status: 'open' } as Booking['timeProposal'] });
    expect(ringQueue([suggested], NOW, NONE)).toEqual([]);
  });

  test('Accept waiting out its Undo counts as answered (Undo brings the ring back)', () => {
    expect(ringQueue([job()], NOW, new Set(['b1']))).toEqual([]);
    expect(ids(ringQueue([job()], NOW, new Set(['other'])))).toEqual(['b1']);
  });

  test('a booking that stopped waiting stops: ran out (auto-cancel on), or its slot has started', () => {
    const ranOut = job({ responseDeadline: { respondBy: iso(-MIN), enforced: true, windowMins: 30 } });
    expect(ringQueue([ranOut], NOW, NONE)).toEqual([]);
    expect(ringQueue([job({ scheduledAtIso: iso(-MIN) })], NOW, NONE)).toEqual([]);
  });

  test('past the deadline with auto-cancel off it can still be answered, so it still rings', () => {
    const late = job({ responseDeadline: { respondBy: iso(-MIN), enforced: false, windowMins: 30 } });
    expect(ids(ringQueue([late], NOW, NONE))).toEqual(['b1']);
  });

  test('the same list in any order gives the same queue', () => {
    const a = job({ id: 'a' });
    const b = job({ id: 'b' });
    expect(ids(ringQueue([b, a], NOW, NONE))).toEqual(['a', 'b']);
    expect(ids(ringQueue([a, b], NOW, NONE))).toEqual(['a', 'b']);
  });
});

describe('shouldRing', () => {
  const on = { hasGarage: true, supportSession: false, inFront: true, waiting: 1 };

  test('rings while the app is in front with a booking waiting', () => {
    expect(shouldRing(on)).toBe(true);
  });

  test('silent with nothing waiting, in the background, signed out, or for Detlio support', () => {
    expect(shouldRing({ ...on, waiting: 0 })).toBe(false);
    expect(shouldRing({ ...on, inFront: false })).toBe(false);
    expect(shouldRing({ ...on, hasGarage: false })).toBe(false);
    expect(shouldRing({ ...on, supportSession: true })).toBe(false);
  });
});

test('a ring push is told apart by its data', () => {
  expect(isRingPush({ kind: 'new_booking', url: '/bookings' })).toBe(true);
  expect(isRingPush({ url: '/bookings' })).toBe(false);
  expect(isRingPush(null)).toBe(false);
  expect(isRingPush('new_booking')).toBe(false);
});
