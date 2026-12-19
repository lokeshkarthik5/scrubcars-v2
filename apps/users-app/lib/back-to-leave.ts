import { msg } from '@repo/core/i18n';

/**
 * "Press back again to leave" on Home (B6). Android's hardware back on the Home tab used to
 * close the app at once; now the first press shows a small toast for two seconds, and only a
 * second press inside those two seconds leaves. Every other screen keeps its own back.
 * The rule, pure for tests; the hook is use-back-to-leave.ts.
 */

/** How long (ms) the second press may take. */
export const LEAVE_WINDOW_MS = 2000;

export const LEAVE_HINT = msg('Press back again to leave Detlio');

/** What a back press on Home does, given when the last one was (null: none yet). */
export function backOnHome(lastPress: number | null, now: number, windowMs = LEAVE_WINDOW_MS): 'leave' | 'warn' {
  return lastPress !== null && now - lastPress <= windowMs ? 'leave' : 'warn';
}
