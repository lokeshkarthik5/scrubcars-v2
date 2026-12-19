import { type Href, router } from 'expo-router';

import { garageBookOnNow } from './garage-book';
import { jobsPathFor } from './jobs-link';

/**
 * Opens a page (P-01). A page in Business, Jobs or Customers opens inside that tab's stack
 * with the stack's first page under it (`withAnchor`), so its Back lands on Business, Jobs
 * or Customers even when it was opened from Home, a notification or a link. With Garage
 * Book off there is no Business page to put under it.
 */
export function go(path: string) {
  router.push(path as Href, { withAnchor: garageBookOnNow() });
}

/** The router as it is at run time: `linkTo` is there but left out of Expo Router's public type. */
type LinkingRouter = {
  linkTo?: (href: string, options: { event: 'NAVIGATE'; __internal__popToNavigator: true }) => void;
};

/**
 * Opens a tab at its first page (review fix). In Expo Router 58 a plain NAVIGATE pushes inside a
 * tab's mounted stack unless that page is already on top, so Business › Settings, Home, then
 * Business again left Business, Settings, Business, and grew on every round trip. This is the
 * NAVIGATE a deep link sends (fork/useLinking.native): it switches tab and pops that tab's stack
 * back to the page when it is in it (pushing it only when it isn't), so swipe-back and Android's
 * back see the stack as it was, without copies.
 */
export function openTab(href: string) {
  const linkTo = (router as unknown as LinkingRouter).linkTo;
  if (linkTo) linkTo(href, { event: 'NAVIGATE', __internal__popToNavigator: true });
  else router.navigate(href as Href);
}

type Place = 'home' | 'jobs' | 'customers' | 'business';

/** Each place's own first page: where a page with nothing under it goes back to. */
export const PLACE_HOME: Record<Place, string> = {
  home: '/home',
  jobs: '/book/jobs',
  customers: '/book/customers',
  business: '/book/business',
};

/**
 * Where a Detlio booking waiting for an answer is shown (P-02): with Garage Book on, Jobs
 * with the Detlio filter (the job lit up when given); off, Bookings › New as before.
 */
export function detlioRequestsPath(job?: string | null, bookOn = garageBookOnNow()): string {
  return jobsPathFor(`/bookings?tab=new${job ? `&job=${encodeURIComponent(job)}` : ''}`, bookOn);
}
