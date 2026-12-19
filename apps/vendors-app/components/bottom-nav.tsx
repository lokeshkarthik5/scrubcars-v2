import { LinearGradient } from 'expo-linear-gradient';
import { usePathname } from 'expo-router';
import type { ReactElement } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useIsVendorAdmin } from '@/lib/auth';
import { useGarageBookOn } from '@/lib/garage-book';
import { openTab } from '@/lib/nav';
import { BookNav } from './book/book-nav';
import { Glass } from '@repo/native-ui/finish';
import { NavTab, useNavLight } from './nav/nav-tab';
import { IconCalendar, IconChartBar, IconHome, IconSettings, IconTool, type IconProps } from '@repo/native-ui/icons';
import { createStyles, useColors } from '@repo/native-ui/theme';
import { msg, useT } from '@repo/core/i18n';

const ITEMS: { href: string; label: string; icon: (props: IconProps) => ReactElement; adminOnly?: boolean }[] = [
  { href: '/home', label: msg('Home'), icon: IconHome },
  { href: '/bookings', label: msg('Bookings'), icon: IconCalendar },
  { href: '/services', label: msg('Services'), icon: IconTool, adminOnly: true },
  { href: '/earnings', label: msg('Earnings'), icon: IconChartBar, adminOnly: true },
  { href: '/settings', label: msg('Settings'), icon: IconSettings, adminOnly: true },
];

const NAV_HEIGHT = 64;
const NAV_GAP = 20;

/** How much a scrolling screen leaves clear at its end (the web's FLOATING_NAV_CLEARANCE). */
export function useNavClearance() {
  const insets = useSafeAreaInsets();
  return NAV_HEIGHT + NAV_GAP + insets.bottom + 16;
}

/**
 * BottomNav (packages/ui/src/sc/garage-nav.tsx): the garage's tabs on the customer app's
 * floating glass pill (owner, 10 Nov 2026: "Yes, restyle them"), the same order and
 * places as before; an operator gets Home and Bookings. The tab you are on sits in the
 * graphite orb with its ring of light (popping in once, simply there under Reduce Motion), the
 * others are brushed silver, each labelled in T5. No pearl +: the garage has no action
 * that belongs in the bar.
 */
export function BottomNav() {
  // Garage Book's bar (Home · Jobs · + · Customers · Business) while the book is on (0072);
  // the same pill, height and clearance, so useNavClearance holds for both.
  const book = useGarageBookOn();
  return book ? <BookNav /> : <GarageTabs />;
}

function GarageTabs() {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const pathname = usePathname();
  const isAdmin = useIsVendorAdmin();
  const insets = useSafeAreaInsets();
  const items = ITEMS.filter((item) => isAdmin || !item.adminOnly);
  const current = items.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))?.href ?? null;
  const { measure, light } = useNavLight(current);

  return (
    <>
      {/* The fade, so content scrolling beneath the pill fades out. */}
      <LinearGradient pointerEvents="none" colors={[colors.scrimClear, colors.scrim]} style={styles.scrim} />
      <Glass
        radius={999}
        accessibilityRole="tablist"
        style={[
          styles.nav,
          // Five tabs fill the width as the web's do; an operator's two sit in a shorter pill.
          { bottom: Math.max(NAV_GAP, insets.bottom), width: items.length * 76 + 16 },
        ]}
      >
        <View style={styles.row}>
          {items.map(({ href, label, icon }) => {
            const active = current === href;
            return (
              <NavTab
                key={href}
                label={t(label)}
                icon={icon}
                active={active}
                onLayout={measure(href)}
                onPress={() => {
                  if (!active) openTab(href);
                }}
              />
            );
          })}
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
    maxWidth: '91%',
    height: NAV_HEIGHT,
    borderRadius: 999,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: c.navShadowOpacity * 0.6,
    shadowRadius: 18,
  },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8 },
}));
