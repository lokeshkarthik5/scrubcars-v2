import { formatClock } from '@repo/core/format';
import { customerTag, istDateKey } from '@repo/core/garage-book';
import { t } from '@repo/core/i18n';

import { dayMonth } from './garage-book-2';

/**
 * A customer tile's visit line (1.0.1 P-11): "Last visit 19 Dec, 10:20 am" on India's
 * calendar and clock, from the row's lastVisitAt; null with no visit yet (or a bad date).
 */
export function lastVisitLine(lastVisitAt: string | null): string | null {
  if (!lastVisitAt) return null;
  const at = new Date(lastVisitAt);
  if (Number.isNaN(at.getTime())) return null;
  return t('Last visit {date}, {time}', { date: dayMonth(istDateKey(at)), time: formatClock(at) });
}

/**
 * The words on a customer tile's right (core's customerTag), or null when the tile already
 * says it: "Via Detlio" next to the DETLIO tag, or "Last 18 Dec" over the Last visit line
 * (1.0.1 simulator check). Due, owed and New stay.
 */
export function customerRowTag(row: Parameters<typeof customerTag>[0]): ReturnType<typeof customerTag> | null {
  const tag = customerTag(row);
  if (tag.tone !== 'quiet') return tag;
  if (row.viaDetlio) return null;
  return lastVisitLine(row.lastVisitAt) ? null : tag;
}
