import { type ReactElement, useEffect, useRef, useState } from 'react';
import { Animated, Easing, type LayoutChangeEvent, Pressable, View } from 'react-native';

import { NavOrb, RedLight } from '@repo/native-ui/finish';
import type { IconProps } from '@repo/native-ui/icons';
import { EASE_SETTLE, TAP_OUT_MS, useReduceMotion } from '@repo/native-ui/motion';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors, useFinish } from '@repo/native-ui/theme';

/** Where the 21-point silver icon sits, the orb's size, so an orb and an icon line up across the bar. */
const ICON_BOX = 30;
const LIGHT = 16;

/**
 * One tab of the floating bar (both of the garage's bars): the lit tab in the graphite orb,
 * the others brushed silver, a T5 label under each. Pressed, the icon lifts 2 points and the
 * tab dims a touch, on the native driver, and settles back (none of the lift under Reduce
 * Motion). `onLayout` tells the bar where it is, for the red light that slides under the lit tab.
 */
export function NavTab({
  label,
  icon: Icon,
  active,
  onPress,
  onLayout,
  maxWidth,
}: {
  label: string;
  icon: (props: IconProps) => ReactElement;
  active: boolean;
  onPress: () => void;
  onLayout?: (event: LayoutChangeEvent) => void;
  maxWidth?: number;
}) {
  const colors = useColors();
  const styles = useStyles();
  const { fx, scheme } = useFinish();
  const reduce = useReduceMotion();
  // Light keeps the bar's own ink: the brushed metal is drawn for a dark glass bar.
  const silver = scheme === 'dark';
  const press = useRef(new Animated.Value(0)).current;
  const to = (value: number) =>
    Animated.timing(press, {
      toValue: value,
      duration: value ? 90 : TAP_OUT_MS,
      easing: value ? Easing.out(Easing.quad) : EASE_SETTLE,
      useNativeDriver: true,
    }).start();
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      onPressIn={() => to(1)}
      onPressOut={() => to(0)}
      onLayout={onLayout}
      style={[styles.tab, maxWidth ? { maxWidth } : styles.grow]}
    >
      <Animated.View
        style={[
          styles.inner,
          {
            opacity: press.interpolate({ inputRange: [0, 1], outputRange: [1, 0.78] }),
            transform: [{ translateY: press.interpolate({ inputRange: [0, 1], outputRange: [0, reduce ? 0 : -2] }) }],
          },
        ]}
      >
        {active ? (
          <NavOrb>
            <Icon size={17} line={1.9} color="#FFFFFF" />
          </NavOrb>
        ) : (
          <View style={styles.icon}>
            <Icon size={21} line={1.6} metal={silver} color={silver ? undefined : fx.quietBright} />
          </View>
        )}
        {/* Tamil is longer: one line, shrunk to fit its tab. */}
        <T
          variant="t5"
          weight={active ? 600 : 500}
          lh={11}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
          color={active ? colors.textPrimary : silver ? '#B4B4BC' : fx.quietBright}
        >
          {label}
        </T>
      </Animated.View>
    </Pressable>
  );
}

/**
 * The small red light under the lit tab, sliding to a newly lit one (settling in 260 ms; at
 * once under Reduce Motion). `tabs` are the tabs' places in the row, by key.
 */
export function useNavLight(activeKey: string | null) {
  const reduce = useReduceMotion();
  const [places, setPlaces] = useState<Record<string, number>>({});
  const x = useRef(new Animated.Value(0)).current;
  const placed = useRef(false);
  const target = activeKey ? places[activeKey] : undefined;
  useEffect(() => {
    if (target === undefined) return;
    if (!placed.current || reduce) {
      x.setValue(target);
      placed.current = true;
      return;
    }
    Animated.timing(x, { toValue: target, duration: 260, easing: EASE_SETTLE, useNativeDriver: true }).start();
  }, [target, reduce, x]);
  const measure = (key: string) => (event: LayoutChangeEvent) => {
    const { x: left, width } = event.nativeEvent.layout;
    const centre = left + width / 2 - LIGHT / 2;
    setPlaces((now) => (now[key] === centre ? now : { ...now, [key]: centre }));
  };
  return { measure, light: target === undefined ? null : <NavLight x={x} /> };
}

function NavLight({ x }: { x: Animated.Value }) {
  const styles = useStyles();
  return (
    <Animated.View pointerEvents="none" style={[styles.light, { transform: [{ translateX: x }] }]}>
      <RedLight width={LIGHT} />
    </Animated.View>
  );
}

const useStyles = createStyles(() => ({
  // minWidth: 52, maxWidth set by the bar; a longer Tamil label shrinks rather than widening the tab.
  tab: { minHeight: 48, minWidth: 52, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1 },
  inner: { alignItems: 'center', justifyContent: 'center', gap: 2 },
  icon: { height: ICON_BOX, alignItems: 'center', justifyContent: 'center' },
  light: { position: 'absolute', left: 0, bottom: 4 },
}));
