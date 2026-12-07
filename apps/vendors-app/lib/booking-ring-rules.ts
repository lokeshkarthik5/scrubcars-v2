import type { Booking } from '@repo/core/types';

import { needsAnswer, slotPassed } from './jobs';

/**
 * The new-booking ring (owner, 5 Dec 2026): while the app is open, a booking
 * waiting for this garage's answer rings loudly, full screen, until someone
 * answers it with Accept, Can't do or Other time. There is no "Seen" or
 * "Silence". Pure, with the clock passed in; lib/booking-ring.ts plays it.
 */

/** Vibrate, pause, vibrate, long pause (ms), over and over, as a phone call does. */
export const RING_VIBRATION = [0, 700, 300, 700, 1300];

/**
 * The bookings that ring now, the one to answer first at the front: waiting
 * for this garage (not on suggested times, not already lost, its slot still
 * ahead) and not being accepted this moment (the five-second Undo counts as
 * answered: Undo brings the ring back). Oldest deadline first; one with no
 * deadline (older or pay-later bookings) is due by its slot.
 */
export function ringQueue(bookings: readonly Booking[], now: number, accepting: ReadonlySet<string>): Booking[] {
  return bookings
    .filter((b) => needsAnswer(b, now) && !slotPassed(b, now) && !accepting.has(b.id))
    .sort((a, b) => answerBy(a) - answerBy(b) || a.id.localeCompare(b.id));
}

function answerBy(b: Booking): number {
  const deadline = Date.parse(b.responseDeadline?.respondBy ?? '');
  return Number.isNaN(deadline) ? Date.parse(b.scheduledAtIso) : deadline;
}

export interface RingState {
  /** Signed in with a garage open. */
  hasGarage: boolean;
  /** Detlio staff acting inside the garage: never theirs to answer. */
  supportSession: boolean;
  /** The app is on screen. In the background the push's own sound takes over. */
  inFront: boolean;
  waiting: number;
}

/** Whether the screen shows and the sound plays. */
export function shouldRing(state: RingState): boolean {
  return state.hasGarage && !state.supportSession && state.inFront && state.waiting > 0;
}

/** The push's `data.kind` for a new booking's ring (apps/server/src/lib/expo-push.ts). */
export const RING_PUSH_KIND = 'new_booking';

export function isRingPush(data: unknown): boolean {
  return typeof data === 'object' && data !== null && (data as { kind?: unknown }).kind === RING_PUSH_KIND;
}

/** The Android channel the server's ring pushes name (`channelId`); made in lib/push-device.ts. */
export const RING_CHANNEL_ID = 'new-bookings';
