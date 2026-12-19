/**
 * Every screen under app/(tabs), by its route name. Expo Router 58 shows only the screens a
 * Tabs layout declares: any other one is sent straight back to the first tab (Home), so a
 * screen missing here can't be opened at all, by tap or by link. tab-screens.test.ts checks
 * these lists against the files, so a new screen can't be forgotten.
 *
 * Since 1.0.1 (P-01) Business, Jobs and Customers are each a real page stack inside their
 * tab: a group folder ((business), (jobs), (customers)) with a Stack layout, so a page slides
 * in from the right, swipes back on an iPhone, and Android's back pops it. A group adds
 * nothing to the address: /book/stock is still /book/stock, so links and pushes are unchanged.
 * Each stack's first page (its anchor) sits under any page opened into it, so Back from a
 * Business page always lands on Business, never Home.
 *
 * Home is first: the tab the app opens on and falls back to.
 */
export const TAB_SCREENS = ['home', 'bookings', 'book/new', '(business)', '(jobs)', '(customers)'] as const;

export type Section = '(business)' | '(jobs)' | '(customers)';

/**
 * Each section's pages, its anchor first. Services, Earnings and Settings are tabs of their
 * own while Garage Book is off; they live in the Business stack all the same (the bar opens
 * them there, with no slide), so one address is one screen.
 */
export const SECTION_SCREENS: Record<Section, readonly string[]> = {
  '(business)': [
    'book/business',
    'book/stats',
    'book/owed',
    'book/team',
    'book/expenses',
    'book/link',
    'book/payments',
    'book/import',
    'book/stock/index',
    'book/stock/order',
    'book/stock/[id]',
    // Monthly plans (0091, P-12).
    'book/plans',
    'profile',
    // Finish your garage (1.0.1 P-08).
    'setup',
    'services',
    'earnings',
    'reviews',
    'photos',
    'requests',
    'guarantee',
    'agreement',
    'account',
    'settings/index',
    'settings/notifications',
    'settings/documents',
    'settings/members',
    'settings/luxury',
  ],
  '(jobs)': ['book/jobs', 'book/bill/[ref]'],
  '(customers)': [
    'book/customers/index',
    'book/customers/new',
    'book/customers/[id]',
    'book/reminders',
    // Enquiries (0088, 0089).
    'book/enquiries/index',
    'book/enquiries/new',
    'book/enquiries/import',
    'book/enquiries/stats',
    'book/enquiries/connect',
    'book/enquiries/automations',
    'book/enquiries/[id]/index',
    'book/enquiries/[id]/book',
  ],
};

/** Where a section's stack starts: what sits under a page opened straight into it. */
export const SECTION_ANCHOR: Record<Section, string> = {
  '(business)': 'book/business',
  '(jobs)': 'book/jobs',
  '(customers)': 'book/customers/index',
};

/**
 * The screens with a bar of their own at the bottom (AppShell/BookScreen hasNav={false}):
 * the tab bar is hidden there, or it would sit on top of their Save/Book button. By the
 * page's own route name, inside its section. tab-screens.test.ts checks this against the files too.
 */
export const NAVLESS_SCREENS: ReadonlySet<string> = new Set<string>([
  'book/new',
  'book/bill/[ref]',
  'book/stock/order',
  'book/customers/new',
  // Enquiries: a new one, and Book it.
  'book/enquiries/new',
  'book/enquiries/[id]/book',
]);

interface NavState {
  index?: number;
  routes: ReadonlyArray<{ name: string; state?: NavState }>;
}

/** The page on screen, inside a section's stack if the tab is one: what NAVLESS_SCREENS names. */
export function focusedPage(state: NavState | undefined): string | null {
  if (!state) return null;
  const route = state.routes[state.index ?? state.routes.length - 1];
  if (!route) return null;
  return route.state ? (focusedPage(route.state) ?? route.name) : route.name;
}
