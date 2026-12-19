import { type Href, router, useIsFocused } from 'expo-router';
import { type ComponentRef, type ReactNode, type RefObject, useEffect } from 'react';
import type { ScrollView } from 'react-native';

import { AppShell } from '@/components/app-shell';
import { useGarageBookOn } from '@/lib/garage-book';

/**
 * A Garage Book screen (the web's BookScreen): the app's shell; never shown with the book
 * off (Home instead).
 */
export function BookScreen({
  children,
  gap = 16,
  footer,
  hasNav = true,
  scrollRef,
}: {
  children: ReactNode;
  gap?: number;
  footer?: ReactNode;
  hasNav?: boolean;
  scrollRef?: RefObject<ComponentRef<typeof ScrollView> | null>;
}) {
  const on = useGarageBookOn();
  // Only the page on screen sends Home: a stack's first page can sit unseen under another.
  const focused = useIsFocused();
  useEffect(() => {
    if (!on && focused) router.replace('/home' as Href);
  }, [on, focused]);
  if (!on) return null;
  return (
    <AppShell gap={gap} footer={footer} hasNav={hasNav} scrollRef={scrollRef}>
      {children}
    </AppShell>
  );
}
