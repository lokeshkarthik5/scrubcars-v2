import { Platform } from 'react-native';

type HapticsModule = typeof import('expo-haptics');

let module: HapticsModule | null | undefined;

/** expo-haptics, read on first use: none on the web, in tests, or in a build without it. */
function haptics(): HapticsModule | null {
  if (module !== undefined) return module;
  try {
    module = Platform.OS === 'web' ? null : (require('expo-haptics') as HapticsModule);
  } catch {
    module = null;
  }
  return module;
}

/**
 * A light tick of the phone's vibration on the main actions only (owner, 1.0.1 decision 7):
 * Accept a booking, Save a walk-in, and the bar's +. Never throws, never waits.
 */
export function tick() {
  const h = haptics();
  if (!h) return;
  try {
    void h.impactAsync(h.ImpactFeedbackStyle.Light).catch(() => undefined);
  } catch {
    // No vibration on this phone: the press effect is still there.
  }
}
