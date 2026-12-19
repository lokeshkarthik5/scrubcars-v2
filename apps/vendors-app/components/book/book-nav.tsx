import { type Href, router, usePathname } from 'expo-router';
import type { ReactElement } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';

import { Glass, Pearl, usePearlInk } from '@repo/native-ui/finish';
import { IconCalendar, IconHome, IconLayoutGrid, IconPlus, IconUsers, type IconProps } from '@repo/native-ui/icons';
import { Tap } from '@repo/native-ui/motion';
import { createStyles, useColors } from '@repo/native-ui/theme';
import { msg, useT } from '@repo/core/i18n';

import { tick } from '@/lib/haptics';
import { openTab } from '@/lib/nav';

import { NavTab, useNavLight } from '../nav/nav-tab';

type Place = 'home' | 'jobs' | 'customers' | 'business';

const NAV_HEIGHT = 64;
const NAV_GAP = 20;

const under = (path: string, route: string) => path === route || path.startsWith(`${route}/`);

/** Which tab is lit (the web's bookPlace). Today's Services, Earnings and Settings live under Business. */
export function bookPlace(path: string | null): Place | null {
  if (!path) return null;
  if (under(path, '/home')) return 'home';
  if (under(path, '/book/jobs') || under(path, '/book/bill') || under(path, '/bookings')) return 'jobs';
  if (under(path, '/book/customers') || under(path, '/book/reminders') || under(path, '/book/enquiries')) return 'customers';
  if (
    [
      '/book/business',
      '/book/stats',
      '/book/owed',
      '/book/team',
      '/book/expenses',
      '/book/link',
      '/book/payments',
      '/book/import',
      '/book/stock',
      '/book/plans',
      '/services',
      '/earnings',
      '/settings',
      '/reviews',
      '/photos',
      '/requests',
      '/guarantee',
      '/agreement',
      '/account',
      '/profile',
      '/setup',
    ].some((route) => under(path, route))
  ) {
    return 'business';
  }
  return null;
}

const TABS: { place: Place; href: string; label: string; icon: (props: IconProps) => ReactElement }[] = [
  { place: 'home', href: '/home', label: msg('Home'), icon: IconHome },
  { place: 'jobs', href: '/book/jobs', label: msg('Jobs'), icon: IconCalendar },
  { place: 'customers', href: '/book/customers', label: msg('Customers'), icon: IconUsers },
  { place: 'business', href: '/book/business', label: msg('Business'), icon: IconLayoutGrid },
];

/**
 * Garage Book's bar (the web's components/book/book-nav.tsx): Home · Jobs · + · Customers ·
 * Business on a floating glass pill; the lit tab in the graphite orb with its ring of light
 * (F), the others brushed silver (H), a small red light sliding under the lit one; the pearl
 * + adds a walk-in, with a light tick. Tapping the tab you are on, deep in its pages, takes
 * you back to its first page; tapping another tab opens it at its first page too (openTab),
 * never on a copy of it.
 */
export function BookNav() {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const ink = usePearlInk();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const current = bookPlace(pathname);
  const { measure, light } = useNavLight(current);
  const tab = (item: (typeof TABS)[number]) => {
    const active = current === item.place;
    return (
      <NavTab
        key={item.place}
        label={t(item.label)}
        icon={item.icon}
        active={active}
        maxWidth={68}
        onLayout={measure(item.place)}
        onPress={() => {
          if (!active) openTab(item.href);
          else if (pathname !== item.href) router.dismissTo(item.href as Href);
        }}
      />
    );
  };
  return (
    <>
      <LinearGradient pointerEvents="none" colors={[colors.scrimClear, colors.scrim]} style={styles.scrim} />
      <Glass radius={999} accessibilityRole="tablist" style={[styles.nav, { bottom: Math.max(NAV_GAP, insets.bottom) }]}>
        <View style={styles.row}>
          {TABS.slice(0, 2).map(tab)}
          <Tap
            feel="button"
            accessibilityRole="button"
            accessibilityLabel={t('Add a walk-in job')}
            onPress={() => {
              tick();
              router.push('/book/new' as Href);
            }}
          >
            <Pearl size={48}>
              <IconPlus size={20} color={ink} />
            </Pearl>
          </Tap>
          {TABS.slice(2).map(tab)}
          {light}
        </View>
      </Glass>
    </>
  );
}

const useStyles = createStyles((c) => ({
  scrim: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 96 },
  nav: {
    position: 'absolute',
    alignSelf: 'center',
    width: 340,
    maxWidth: '91%',
    height: NAV_HEIGHT,
    borderRadius: 999,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: c.navShadowOpacity * 0.6,
    shadowRadius: 18,
  },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10 },
}));
