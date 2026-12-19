import { Stack } from 'expo-router';

import { useReduceMotion } from '@repo/native-ui/motion';
import { useColors } from '@repo/native-ui/theme';

import { useGarageBookOn } from '@/lib/garage-book';

/**
 * One tab's page stack (P-01): Business, Jobs or Customers. A page opened in it slides in
 * from the right, an iPhone swipes it back, Android's back pops it, and the tab bar stays.
 * With Garage Book off, Services, Earnings and Settings are tabs of the bar that live in
 * the Business stack, so there they simply appear, with no slide or swipe, as tabs do.
 * No slide under Reduce Motion.
 */
export function SectionStack({ screens }: { screens: readonly string[] }) {
  const colors = useColors();
  const reduce = useReduceMotion();
  const book = useGarageBookOn();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.canvas },
        animation: book && !reduce ? 'slide_from_right' : 'none',
        gestureEnabled: book,
      }}
    >
      {/* Every page declared, its anchor first. */}
      {screens.map((name) => (
        <Stack.Screen key={name} name={name} />
      ))}
    </Stack>
  );
}
