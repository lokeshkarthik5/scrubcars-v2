import { Tabs } from 'expo-router'

import { BottomNav } from '@/components/bottom-nav'
import { useSendWaitingWalkIns } from '@/lib/book-offline'
import { useGarageBookOn } from '@/lib/garage-book'
import { TAB_SCREENS } from '@/lib/tab-screens'
import { useColors } from '@repo/native-ui/theme'

/** Every seat's tabs; BottomNav draws the ones the seat has. */
export default function TabsLayout() {
  const colors = useColors()
  const book = useGarageBookOn()
  // Walk-ins saved with no signal go as soon as there is one (Garage Book, 0072).
  useSendWaitingWalkIns(book)
  return (
    <Tabs
      tabBar={() => <BottomNav />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.canvas },
      }}
    >
      {/* Every screen declared: Expo Router 58 sends an undeclared one back to Home. */}
      {TAB_SCREENS.map((name) => (
        <Tabs.Screen key={name} name={name} />
      ))}
    </Tabs>
  )
}
