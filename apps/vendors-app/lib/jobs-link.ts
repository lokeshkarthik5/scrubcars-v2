import { bookingsTabFromQuery } from './jobs';

/**
 * Bookings' addresses (a push, a link, an old screen's button) on the one Jobs screen when
 * Garage Book is on (1.0.1 P-02): a new booking, or one named by `job=`, opens Jobs › Detlio
 * with it lit; Done and the calendar open Month. With the book off, or any other address,
 * the path is returned as it was.
 */
export function jobsPathFor(path: string, bookOn: boolean): string {
  if (!bookOn) return path;
  const [pathname, query = ''] = path.split('?');
  if (pathname !== '/bookings') return path;
  const params = new URLSearchParams(query);
  const job = params.get('job');
  const tab = bookingsTabFromQuery(params.get('tab'));
  if (tab === 'done') return '/book/jobs?view=done';
  if (tab === 'calendar') return '/book/jobs?view=month';
  if (job || tab === 'new') return `/book/jobs?filter=detlio${job ? `&job=${encodeURIComponent(job)}` : ''}`;
  return '/book/jobs?filter=detlio';
}
