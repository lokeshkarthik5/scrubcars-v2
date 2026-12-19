import { Tabs } from 'expo-router';

import { BottomNav } from '@/components/bottom-nav';
import { useSendWaitingWalkIns } from '@/lib/book-offline';
import { useGarageBookOn } from '@/lib/garage-book';
import { focusedPage, NAVLESS_SCREENS, TAB_SCREENS } from '@/lib/tab-screens';
import { useColors } from '@repo/native-ui/theme';

/** Every seat's tabs; BottomNav draws the ones the seat has. Business, Jobs and Customers are page stacks. */
export default function TabsLayout() {
  const colors = useColors();
  const book = useGarageBookOn();
  // Walk-ins saved with no signal go as soon as there is one (Garage Book, 0072).
  useSendWaitingWalkIns(book);
  return (
    <Tabs
      // A screen with its own bottom bar (Book it, Add a walk-in…) has no tab bar over it,
      // read through the section's stack to the page on screen.
      tabBar={({ state }) => (NAVLESS_SCREENS.has(focusedPage(state) ?? '') ? null : <BottomNav />)}
      // Back from a tab goes to the tab you came from, not always Home (the Tabs default).
      // Inside a section, Back pops its stack first.
      backBehavior="history"
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.canvas } }}
    >
      {/* Every screen declared: Expo Router 58 sends an undeclared one back to Home. */}
      {TAB_SCREENS.map((name) => (
        <Tabs.Screen key={name} name={name} />
      ))}
    </Tabs>
  );
}
