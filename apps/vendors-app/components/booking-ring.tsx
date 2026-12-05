import { useNow } from '@repo/core/hooks/use-now';
import type { Booking } from '@repo/core/types';
import { useT } from '@repo/core/i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, Modal, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconBellRinging } from '@repo/native-ui/icons';
import { useReduceMotion } from '@repo/native-ui/motion';
import { Disc } from '@repo/native-ui/primitives';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';
import { ToastHost } from '@repo/native-ui/toast';
import { useAuth } from '@/lib/auth';
import { startRinging, stopRinging } from '@/lib/booking-ring';
import { ringQueue, shouldRing } from '@/lib/booking-ring-rules';
import { useAcceptingIds } from '@/lib/deferred-status';
import { useVendorBookings } from '@/lib/use-vendor-bookings';

import { NewBookingCard } from './new-booking-card';
import { useSupportSession } from './support-session-banner';

/**
 * The new-booking ring (owner, 5 Dec 2026): over everything while the app is
 * open, as long as a booking waits for this garage's answer. The booking's own
 * card (the same Accept, Other time and Can't do, the same countdown), oldest
 * deadline first, with a loud looping ring and vibration. Answering is the only
 * way to stop it; it also stops when the booking stops waiting (accepted on
 * another phone, cancelled, ran out). A failed answer shows its error here and
 * keeps ringing, so it can be tried again.
 */
export function BookingRing() {
  const hasGarage = useAuth((s) => s.vendor !== null);
  return hasGarage ? <RingWatch /> : null;
}

/** On screen. iOS's brief 'inactive' (Control Centre, a call coming in) still counts. */
function useInFront(): boolean {
  const [inFront, setInFront] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setInFront(state !== 'background'));
    return () => subscription.remove();
  }, []);
  return inFront;
}

function RingWatch() {
  // Also keeps the jobs polled every 10 seconds wherever the app is.
  const { bookings, reload } = useVendorBookings();
  const now = useNow(5_000);
  const supportSession = useSupportSession();
  const inFront = useInFront();
  const pendingIds = useMemo(() => bookings.filter((b) => b.status === 'pending').map((b) => b.id), [bookings]);
  const acceptingKey = useAcceptingIds(pendingIds);
  const queue = useMemo(
    () => ringQueue(bookings, now, new Set(acceptingKey ? acceptingKey.split(' ') : [])),
    [bookings, now, acceptingKey]
  );
  const on = shouldRing({ hasGarage: true, supportSession, inFront, waiting: queue.length });

  useEffect(() => {
    if (on) void startRinging();
    else stopRinging();
  }, [on]);
  // Signed out or the garage closed: silence.
  useEffect(() => stopRinging, []);

  const current = queue[0];
  if (!on || !current) return null;
  return <RingScreen booking={current} count={queue.length} now={now} onChanged={reload} />;
}

function RingScreen({
  booking,
  count,
  now,
  onChanged,
}: {
  booking: Booking;
  count: number;
  now: number;
  onChanged: () => void;
}) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const pulse = useRef(new Animated.Value(1)).current;

  // Said once for each booking that comes up, for a screen reader.
  const announcement = t('New booking. Answer it to stop the ringing.');
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(announcement);
  }, [booking.id, announcement]);

  useEffect(() => {
    if (reduceMotion) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.12, duration: 350, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 350, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduceMotion]);

  return (
    // The back button does nothing: only an answer closes it.
    <Modal visible animationType="fade" statusBarTranslucent onRequestClose={() => undefined}>
      <View
        accessibilityViewIsModal
        style={[styles.screen, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 16 }]}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.head}>
            <Animated.View style={{ transform: [{ scale: pulse }] }}>
              <Disc size={64} strong>
                <IconBellRinging size={30} stroke={1.75} color={colors.textPrimary} />
              </Disc>
            </Animated.View>
            <T accessibilityRole="header" variant="title" align="center">
              {t('New booking')}
            </T>
            <T size={15} lh={21} color={colors.textSecondary} align="center">
              {t('Answer it to stop the ringing.')}
            </T>
            {count > 1 ? (
              <T num size={13} weight={500} color={colors.textSecondary} align="center">
                {t('1 of {count} new bookings', { count })}
              </T>
            ) : null}
          </View>
          <NewBookingCard key={booking.id} booking={booking} now={now} onChanged={onChanged} detailsLink={false} />
        </ScrollView>
      </View>
      {/* A native modal covers the root's toasts: an answer's error shows here. */}
      <ToastHost />
    </Modal>
  );
}

const useStyles = createStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { paddingHorizontal: 16, gap: 20, flexGrow: 1, justifyContent: 'center' },
  head: { alignItems: 'center', gap: 10, paddingHorizontal: 8 },
}));
