import { t } from '@repo/core/i18n';
import { toast } from '@repo/native-ui/toast';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { BackHandler, Platform } from 'react-native';

import { backOnHome, LEAVE_HINT, LEAVE_WINDOW_MS } from './back-to-leave';

/** For the Home tab's screen: while it is focused on Android, back asks twice before leaving. */
export function useBackToLeave() {
  const last = useRef<number | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return undefined;
      last.current = null;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        const now = Date.now();
        if (backOnHome(last.current, now) === 'leave') {
          BackHandler.exitApp();
          return true;
        }
        last.current = now;
        toast.plain(t(LEAVE_HINT), { durationMs: LEAVE_WINDOW_MS, id: 'back-to-leave' });
        return true;
      });
      return () => sub.remove();
    }, [])
  );
}
