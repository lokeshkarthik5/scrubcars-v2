/**
 * Every screen under app/(tabs), by its route name. Expo Router 58 shows only the screens a
 * Tabs layout declares: any other one is sent straight back to the first tab (Home), so a
 * screen missing here can't be opened at all, by tap or by link. tab-screens.test.ts checks
 * this list against the files, so a new screen can't be forgotten.
 *
 * Home is first: the tab the app opens on and falls back to.
 */
export const TAB_SCREENS = [
  'home',
  'bookings',
  'services',
  'earnings',
  'settings/index',
  'settings/notifications',
  'account',
  'reviews',
  'requests',
  'guarantee',
  'agreement',
  'photos',
  'settings/documents',
  'settings/members',
  'settings/luxury',
  // Garage Book (0072) and what came with it.
  'book/jobs',
  'book/new',
  'book/bill/[ref]',
  'book/customers/index',
  'book/customers/new',
  'book/customers/[id]',
  'book/reminders',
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
  // Enquiries (0088, 0089).
  'book/enquiries/index',
  'book/enquiries/new',
  'book/enquiries/import',
  'book/enquiries/stats',
  'book/enquiries/connect',
  'book/enquiries/automations',
  'book/enquiries/[id]/index',
  'book/enquiries/[id]/book',
] as const;

/**
 * The screens with a bar of their own at the bottom (AppShell/BookScreen hasNav={false}):
 * the tab bar is hidden there, or it would sit on top of their Save/Book button.
 * tab-screens.test.ts checks this against the files too.
 */
export const NAVLESS_SCREENS: ReadonlySet<string> = new Set<(typeof TAB_SCREENS)[number]>([
  'book/new',
  'book/bill/[ref]',
  'book/stock/order',
  'book/customers/new',
  // Enquiries: a new one, and Book it.
  'book/enquiries/new',
  'book/enquiries/[id]/book',
]);
