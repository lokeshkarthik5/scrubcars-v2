import { useT } from '@repo/core/i18n';
import { type ReactNode, useEffect, useRef } from 'react';
import { Animated, type GestureResponderHandlers, PanResponder, type PanResponderGestureState, View } from 'react-native';

import { IconTrash } from '@repo/native-ui/icons';
import { Tap, useReduceMotion } from '@repo/native-ui/motion';
import { T } from '@repo/native-ui/text';
import { createStyles } from '@repo/native-ui/theme';

/** How wide the red Delete is, and how far a row slides to show it. */
const REVEAL = 88;

/** A drag is a swipe once it has gone this far sideways, and mostly sideways, never a scroll. */
const START = 12;
const SIDEWAYS = 1.6;

/**
 * Swipe left to show Delete (P-11), for the garage app, which has no gesture library: React
 * Native's own PanResponder, on the native driver. It claims a touch only once the finger
 * has moved clearly sideways (12 points, at a shallow angle), so the list's vertical scroll
 * and the iPhone's back swipe from the left edge are never taken; once it has the touch it
 * keeps it. Past half the button (or a quick flick) it stays open; tapping the row while
 * open closes it. One row is open at a time: the list passes `open` and `onOpenChange`.
 *
 * Without `onDelete` it is the plain row. Screen readers get Delete as an action on the row
 * (the swipe can't be made with VoiceOver on), and a long press offers it too.
 */
export function SwipeRow({
  children,
  onDelete,
  open,
  onOpenChange,
}: {
  children: (handlers: { closeOrPress: (press: () => void) => void }) => ReactNode;
  onDelete?: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const styles = useStyles();
  const reduce = useReduceMotion();
  const x = useRef(new Animated.Value(0)).current;
  const base = useRef(0);
  const live = useRef({ onDelete, onOpenChange, reduce });
  live.current = { onDelete, onOpenChange, reduce };

  const settle = (to: number) => {
    base.current = to;
    if (live.current.reduce) x.setValue(to);
    else Animated.spring(x, { toValue: to, useNativeDriver: true, speed: 24, bounciness: 0 }).start();
  };

  // Another row opened (or the list closed this one): slide shut.
  useEffect(() => {
    if (!open && base.current !== 0) settle(0);
  }, [open]);

  const sideways = (g: PanResponderGestureState) =>
    Boolean(live.current.onDelete) && Math.abs(g.dx) > START && Math.abs(g.dx) > Math.abs(g.dy) * SIDEWAYS;

  const pan = useRef(
    PanResponder.create({
      // Capture: taken from the row's own press as soon as it is a swipe (the press is cancelled).
      onMoveShouldSetPanResponderCapture: (_e, g) => sideways(g),
      onMoveShouldSetPanResponder: (_e, g) => sideways(g),
      // The list's scroll may not take it back mid-swipe.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => x.stopAnimation(),
      onPanResponderMove: (_e, g) => {
        const next = Math.min(0, Math.max(-REVEAL * 1.25, base.current + g.dx));
        x.setValue(next);
      },
      onPanResponderRelease: (_e, g) => {
        const at = base.current + g.dx;
        const show = g.vx < -0.5 || (g.vx <= 0.5 && at < -REVEAL / 2);
        settle(show ? -REVEAL : 0);
        live.current.onOpenChange(show);
      },
      onPanResponderTerminate: () => {
        settle(base.current);
      },
    })
  ).current;

  const handlers: GestureResponderHandlers = onDelete ? pan.panHandlers : {};

  return (
    <View
      style={styles.wrap}
      accessibilityActions={onDelete ? [{ name: 'delete', label: t('Delete') }] : undefined}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'delete') onDelete?.();
      }}
    >
      {onDelete ? (
        <View style={styles.under}>
          <Tap
            feel="button"
            accessibilityRole="button"
            accessibilityLabel={t('Delete')}
            onPress={() => {
              settle(0);
              onOpenChange(false);
              onDelete();
            }}
            style={styles.delete}
          >
            <IconTrash size={18} color="#FFFFFF" />
            <T size={12} weight={600} color="#FFFFFF">
              {t('Delete')}
            </T>
          </Tap>
        </View>
      ) : null}
      <Animated.View {...handlers} style={[styles.front, { transform: [{ translateX: x }] }]}>
        {children({
          closeOrPress: (press) => {
            if (base.current !== 0) {
              settle(0);
              onOpenChange(false);
            } else press();
          },
        })}
      </Animated.View>
    </View>
  );
}

const useStyles = createStyles((c) => ({
  wrap: { position: 'relative', overflow: 'hidden' },
  under: { position: 'absolute', top: 0, bottom: 0, right: 0, width: REVEAL, alignItems: 'stretch', justifyContent: 'center' },
  delete: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: '#E4002B', borderRadius: 14, marginVertical: 6 },
  // Opaque, so the red stays hidden until the row slides.
  front: { backgroundColor: c.canvas },
}));
