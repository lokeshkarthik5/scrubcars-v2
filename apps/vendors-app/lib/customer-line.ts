import { formatClock } from '@repo/core/format';
import { istDateKey } from '@repo/core/garage-book';
import { t } from '@repo/core/i18n';

import { dayMonth } from './garage-book-2';

/**
 * A customer tile's visit line (1.0.1 P-11): "last visit 19 Dec, 10:20 am" on India's
 * calendar and clock, from the row's lastVisitAt; null with no visit yet (or a bad date).
 */
export function lastVisitLine(lastVisitAt: string | null): string | null {
  if (!lastVisitAt) return null;
  const at = new Date(lastVisitAt);
  if (Number.isNaN(at.getTime())) return null;
  return t('last visit {date}, {time}', { date: dayMonth(istDateKey(at)), time: formatClock(at) });
}
