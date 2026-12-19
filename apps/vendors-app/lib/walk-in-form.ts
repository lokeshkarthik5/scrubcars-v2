import { GARAGE_BOOK_LIMITS } from '@repo/core/garage-book';
import { msg } from '@repo/core/i18n';

import { rupeesToPaise } from './garage-book-2';

/**
 * The New walk-in job form's own rules (Partner 1.0.1 B13), pure so each is a test: the
 * "Other" job's price as typed, and the one line above Save that says why it can't be
 * pressed yet.
 */

/** What a price box keeps while typing: digits, a point, and the commas and spaces of "1,500" or "1 500". */
export function walkInPriceTyping(text: string): string {
  return text.replace(/[^\d.,\s₹]/g, '').slice(0, 14);
}

/** The "Other" job's price in paise: "1,500", "1 500" and "₹1500" alike; null (never NaN) when it isn't a price. */
export function walkInPricePaise(text: string): number | null {
  return rupeesToPaise(text, GARAGE_BOOK_LIMITS.linePriceMaxRupees);
}

export interface WalkInFormState {
  /** Services picked from the price list. */
  picked: number;
  /** The "Other" job, when its tile is on. */
  other: { label: string; rupees: string } | null;
  /** A saved customer is chosen, or a plate, phone or name is typed. */
  hasCustomer: boolean;
  /** "Pick a time" is chosen with no time yet. */
  needsTime: boolean;
}

/** Why Save is greyed, in the form's order (English, for t()); null when it can be pressed. */
export function walkInBlocker(state: WalkInFormState): string | null {
  if (!state.hasCustomer) return msg('Add a number plate or phone');
  const otherOk = state.other !== null && state.other.label.trim().length > 0 && walkInPricePaise(state.other.rupees) !== null;
  if (state.picked === 0 && !otherOk) {
    if (state.other !== null && !state.other.label.trim()) return msg('Type the job under “Other”');
    if (state.other !== null) return msg('Add a price for the “Other” job');
    return msg('Pick a service, or add one under “Other”');
  }
  if (state.needsTime) return msg('Pick a time');
  return null;
}
