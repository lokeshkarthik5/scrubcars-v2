import { type Href, router } from 'expo-router';

import { garageBookOnNow } from './garage-book';

/**
 * Opens a page (P-01). A page in Business, Jobs or Customers opens inside that tab's stack
 * with the stack's first page under it (`withAnchor`), so its Back lands on Business, Jobs
 * or Customers even when it was opened from Home, a notification or a link. With Garage
 * Book off there is no Business page to put under it.
 */
export function go(path: string) {
  router.push(path as Href, { withAnchor: garageBookOnNow() });
}

type Place = 'home' | 'jobs' | 'customers' | 'business';

/** Each place's own first page: where a page with nothing under it goes back to. */
export const PLACE_HOME: Record<Place, string> = {
  home: '/home',
  jobs: '/book/jobs',
  customers: '/book/customers',
  business: '/book/business',
};
