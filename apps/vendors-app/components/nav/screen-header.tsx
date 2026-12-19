import { useT } from '@repo/core/i18n';
import { type Href, router, useFocusEffect, useNavigation, usePathname } from 'expo-router';
import { type ReactNode, useCallback } from 'react';
import { BackHandler, View } from 'react-native';

import { IconChevronLeft, IconX } from '@repo/native-ui/icons';
import { Tap } from '@repo/native-ui/motion';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';

import { bookPlace } from '@/components/book/book-nav';
import { HubTitle } from '@/components/hub/parts';
import { useGarageBookOn } from '@/lib/garage-book';
import { PLACE_HOME } from '@/lib/nav';

interface StackLike {
  getState?: () => { type?: string; index?: number } | undefined;
  goBack: () => void;
}

/** Whether this page has another page under it in its own stack (a tab's pages, or the app's). */
function pagesUnder(navigation: StackLike): boolean {
  const state = navigation.getState?.();
  return state?.type === 'stack' && (state.index ?? 0) > 0;
}

/**
 * Back from a page (P-01): the page under it in its stack, as a swipe or Android's back
 * would; with none (it was opened on its own), its parent: the given one, else its tab's
 * first page (Business, Jobs, Customers), else Home. Never Home from a Business page.
 */
export function useBack(parent?: string) {
  const navigation = useNavigation() as unknown as StackLike;
  const pathname = usePathname();
  const book = useGarageBookOn();
  return useCallback(() => {
    if (pagesUnder(navigation)) {
      navigation.goBack();
      return;
    }
    const state = navigation.getState?.();
    const place = bookPlace(pathname);
    const fallback = parent ?? (book && place && place !== 'home' ? PLACE_HOME[place] : '/home');
    // A tab's own screen (the walk-in form) goes back to the tab it came from.
    if (state?.type !== 'stack' && router.canGoBack()) router.back();
    // In the same stack it takes this page's place; in another tab it switches to it.
    else if (bookPlace(fallback) === place) router.replace(fallback as Href);
    else router.navigate(fallback as Href);
  }, [navigation, pathname, book, parent]);
}

/**
 * ScreenHeader (P-04): the one page header. A round Back (40, in a 44 touch) centred on the
 * title's line, the title, an optional action on the right, and a quiet line under the
 * title. In `close` mode (a form) the ✕ is the last thing on the right and the title starts
 * at the left edge. `onBack` is a step back inside the screen (a Settings section, the service form);
 * Android's back button does the same while it is shown. Back's name is "Go back".
 */
export function ScreenHeader({
  title,
  sub,
  right,
  close = false,
  onBack,
  parent,
  back = true,
}: {
  title: string;
  /** A quiet line, or (an enquiry's "Call · New") a row of its own. */
  sub?: ReactNode;
  right?: ReactNode;
  /** An ✕ on the right (a form that is put away) in place of the arrow on the left. */
  close?: boolean;
  onBack?: () => void;
  /** Where Back goes when nothing is under the page. */
  parent?: string;
  /** False: the title alone (a tab's own top level). */
  back?: boolean;
}) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const navigation = useNavigation() as unknown as StackLike;
  const goBack = useBack(parent);
  const press = onBack ?? goBack;

  // Android's back: the screen's own step, or the parent when nothing is under the page.
  // With a page under it, the stack pops it by itself. Only while this page is on screen.
  useFocusEffect(
    useCallback(() => {
      if (!back) return undefined;
      if (!onBack && pagesUnder(navigation)) return undefined;
      if (!onBack && navigation.getState?.()?.type !== 'stack') return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        press();
        return true;
      });
      return () => sub.remove();
    }, [back, onBack, navigation, press])
  );

  // A form's ✕ sits on the right (B9), the title where Back would be; Back stays on the left.
  const closeX = back && close;
  const indent = back && !close;

  return (
    <View style={styles.wrap}>
      <View style={styles.line}>
        {indent ? (
          <Tap feel="icon" accessibilityRole="button" accessibilityLabel={t('Go back')} hitSlop={4} onPress={press} style={styles.disc}>
            <IconChevronLeft size={20} stroke={1.8} />
          </Tap>
        ) : null}
        <T accessibilityRole="header" variant="title" numberOfLines={1} style={styles.title}>
          {title}
        </T>
        {right ? <View style={styles.right}>{right}</View> : null}
        {closeX ? (
          <Tap feel="icon" accessibilityRole="button" accessibilityLabel={t('Close')} hitSlop={4} onPress={press} style={styles.disc}>
            <IconX size={18} stroke={1.8} />
          </Tap>
        ) : null}
      </View>
      {typeof sub === 'string' ? (
        sub ? (
          <T variant="t4" weight={400} color={colors.textSecondary} numberOfLines={1} style={indent ? styles.subIndent : undefined}>
            {sub}
          </T>
        ) : null
      ) : sub ? (
        <View style={indent ? styles.subIndent : undefined}>{sub}</View>
      ) : null}
    </View>
  );
}

/**
 * The title of a screen that is a tab of its own while Garage Book is off (Services,
 * Earnings) and a Business page while it is on: off, the tab's big title as before; on,
 * the one page header with its Back, like every other Business page (1.0.1 P-04).
 */
export function TabPageTitle({ title, parent = '/book/business' }: { title: string; parent?: string }) {
  const book = useGarageBookOn();
  return book ? <ScreenHeader title={title} parent={parent} /> : <HubTitle>{title}</HubTitle>;
}

const useStyles = createStyles((c) => ({
  wrap: { gap: 2 },
  line: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  disc: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: c.disc,
  },
  title: { flex: 1, minWidth: 0 },
  right: { flexShrink: 0 },
  // Under the title, not under the Back: the disc stays centred on the title's line.
  subIndent: { marginLeft: 52 },
}));
