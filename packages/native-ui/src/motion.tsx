import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type ComponentType,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  Dimensions,
  Easing,
  Pressable,
  type PressableProps,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';

import { FINISH_PRESSED_SCALE } from './tokens';

/**
 * The finish's motion (docs/ui-round-2026-11.md §1, packages/ui/src/finish/motion.tsx):
 * one-shot effects only (the one loop is the bottom bar orb's turning ring, NavOrb in
 * finish.tsx), transform and opacity on the native driver, and none at all when the
 * phone asks for less motion, where the content is simply there. This
 * package has no Reanimated of its own, so it uses React Native's Animated, whose
 * native driver runs these on the UI thread too.
 */

// ─── Reduce motion ───────────────────────────────────────────────────────────

let reduceMotion = false;
const reduceListeners = new Set<() => void>();
let reduceWatched = false;

function watchReduceMotion() {
  if (reduceWatched) return;
  reduceWatched = true;
  const set = (on: boolean) => {
    if (on === reduceMotion) return;
    reduceMotion = on;
    reduceListeners.forEach((listener) => listener());
  };
  AccessibilityInfo.isReduceMotionEnabled()
    .then(set)
    .catch(() => undefined);
  AccessibilityInfo.addEventListener('reduceMotionChanged', set);
}

function subscribeReduce(onChange: () => void) {
  watchReduceMotion();
  reduceListeners.add(onChange);
  return () => {
    reduceListeners.delete(onChange);
  };
}

/** Whether the phone's Reduce Motion is on. Read once for the app, then kept in step. */
export function useReduceMotion(): boolean {
  return useSyncExternalStore(
    subscribeReduce,
    () => reduceMotion,
    () => reduceMotion
  );
}

/** The same, outside a component (a press handler deciding whether to fly a dot). */
export function reduceMotionNow(): boolean {
  watchReduceMotion();
  return reduceMotion;
}

// ─── Seen once ───────────────────────────────────────────────────────────────

type Check = () => void;

/** How often waiting views measure themselves while the screen scrolls. */
const SEEN_EVERY_MS = 100;

const SeenContext = createContext<{ add: (check: Check) => () => void } | null>(null);

/**
 * Wraps a scrolling screen so the things in it can tell when they first come into
 * view (the web's IntersectionObserver). The screen calls `notify` from its scroll
 * handler; each waiting thing measures itself once per call until it is seen, and
 * then stops asking.
 */
export function useSeenHost() {
  const checks = useRef(new Set<Check>());
  const value = useMemo(
    () => ({
      add: (check: Check) => {
        checks.current.add(check);
        return () => {
          checks.current.delete(check);
        };
      },
    }),
    []
  );
  // At most every 100ms, and once more after the scroll stops: each check measures a
  // view on the native side, and calling them all on every scroll frame (60 a second,
  // several cards waiting) kept the JS thread busy right when a fling needs it.
  const last = useRef(0);
  const trailing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const run = useCallback(() => {
    last.current = Date.now();
    checks.current.forEach((check) => check());
  }, []);
  const notify = useCallback(() => {
    if (trailing.current) clearTimeout(trailing.current);
    if (Date.now() - last.current >= SEEN_EVERY_MS) run();
    trailing.current = setTimeout(run, SEEN_EVERY_MS);
  }, [run]);
  useEffect(
    () => () => {
      if (trailing.current) clearTimeout(trailing.current);
    },
    []
  );
  return { value, notify };
}

export function SeenProvider({
  value,
  children,
}: {
  value: ReturnType<typeof useSeenHost>['value'];
  children: ReactNode;
}) {
  return <SeenContext.Provider value={value}>{children}</SeenContext.Provider>;
}

/**
 * True from the moment the view is first a third on screen, never false again: what
 * starts a card's one-shot effects (the count-up, the road). Already true under
 * reduce motion, so the figures are simply there.
 */
export type ViewRef = ComponentRef<typeof View>;

export function useSeenOnce(ref: RefObject<ViewRef | null>, threshold = 0.35): boolean {
  const reduce = useReduceMotion();
  const host = useContext(SeenContext);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (seen || reduce) return;
    let gone = false;
    const check = () => {
      ref.current?.measureInWindow((_x: number, y: number, _w: number, height: number) => {
        if (gone || height === 0) return;
        const screen = Dimensions.get('window').height;
        const visible = Math.min(screen, y + height) - Math.max(0, y);
        if (visible >= height * threshold) setSeen(true);
      });
    };
    // Once laid out, then on every scroll the host passes on.
    const first = setTimeout(check, 60);
    const remove = host?.add(check);
    return () => {
      gone = true;
      clearTimeout(first);
      remove?.();
    };
  }, [ref, seen, reduce, host, threshold]);
  return seen || reduce;
}

// ─── One-shot entrances ──────────────────────────────────────────────────────

/** The finish's settle (cubic-bezier(.22,1,.36,1)) and spring (.34,1.56,.64,1). */
export const EASE_SETTLE = Easing.bezier(0.22, 1, 0.36, 1);
export const EASE_SPRING = Easing.bezier(0.34, 1.56, 0.64, 1);

/**
 * A value that runs 0 → 1 once, after `delay`, for `duration` ms: the one clock an
 * entrance reads. At 1 from the start under reduce motion.
 */
export function useOneShot({
  play = true,
  delay = 0,
  duration = 400,
  easing = EASE_SETTLE,
  native = true,
}: {
  play?: boolean;
  delay?: number;
  duration?: number;
  easing?: (value: number) => number;
  /** False for what the native driver cannot move (an SVG line's dash): run on the JS thread. */
  native?: boolean;
} = {}): Animated.Value {
  const reduce = useReduceMotion();
  const value = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  const done = useRef(reduce);
  // Read when it starts: a caller's inline easing is a new function every render, and must
  // not restart (or strand) a run already going.
  const timing = useRef({ delay, duration, easing, native });
  timing.current = { delay, duration, easing, native };
  useEffect(() => {
    if (done.current) return;
    if (reduce) {
      value.setValue(1);
      done.current = true;
      return;
    }
    if (!play) return;
    done.current = true;
    const { delay: wait, duration: length, easing: curve, native: onNative } = timing.current;
    const run = Animated.timing(value, { toValue: 1, duration: length, delay: wait, easing: curve, useNativeDriver: onNative });
    run.start();
    // Cut short, it ends where it was going: content is never left half shown.
    return () => {
      run.stop();
      value.setValue(1);
    };
  }, [play, reduce, value]);
  return value;
}

/** fx-rise: in from 10 px below, a touch smaller, one after another by `index`. */
export function Rise({
  index = 0,
  delay = 0,
  play = true,
  style,
  children,
}: {
  index?: number;
  delay?: number;
  play?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const p = useOneShot({ play, delay: index * 35 + delay, duration: 400 });
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: p,
          transform: [
            { translateY: p.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) },
            { scale: p.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** fx-pop: from half size with a spring, once. */
export function Pop({
  play = true,
  delay = 0,
  style,
  children,
}: {
  play?: boolean;
  delay?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const p = useOneShot({ play, delay, duration: 420, easing: EASE_SPRING });
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: p.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
          transform: [{ scale: p.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/**
 * fx-press: a Pressable that dips to 0.96 with a spring while held and springs back.
 * No dip under reduce motion.
 */
export function PressScale({
  style,
  children,
  onPressIn,
  onPressOut,
  scaleTo = FINISH_PRESSED_SCALE,
  ...props
}: Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
  scaleTo?: number;
}) {
  const reduce = useReduceMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const { outer, inner } = splitPlacement(style);
  const to = (value: number) =>
    Animated.spring(scale, {
      toValue: value,
      useNativeDriver: true,
      speed: 40,
      bounciness: value === 1 ? 8 : 0,
    }).start();
  return (
    <Pressable
      {...props}
      style={outer}
      onPressIn={(event) => {
        if (!reduce && !props.disabled) to(scaleTo);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        if (!reduce) to(1);
        onPressOut?.(event);
      }}
    >
      <Animated.View style={[inner, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

// ─── Tap: the one press feel (garage app 1.0.1) ──────────────────────────────

/**
 * How a pressed thing answers, by kind: a card or tile sinks to 97% and dims a touch, a
 * solid button to 96%, a full-width list row dims with the smallest sink (a 3% shrink
 * reads as a jump on a row the width of the phone), and a small icon or link dims more.
 * `none` keeps the press for a surface that must not move (a sheet's backdrop).
 */
export type TapFeel = 'card' | 'button' | 'row' | 'icon' | 'none';

const TAP_FEEL: Record<TapFeel, { scale: number; opacity: number }> = {
  card: { scale: 0.97, opacity: 0.86 },
  button: { scale: FINISH_PRESSED_SCALE, opacity: 0.92 },
  row: { scale: 0.985, opacity: 0.7 },
  icon: { scale: 0.92, opacity: 0.62 },
  none: { scale: 1, opacity: 1 },
};

/** In quickly while the finger lands, back in about 160 ms: no spring overshoot, no bounce. */
const TAP_IN_MS = 90;
export const TAP_OUT_MS = 160;

const AnimatedPressable = Animated.createAnimatedComponent(Pressable) as unknown as ComponentType<
  Omit<PressableProps, 'style'> & { style?: unknown }
>;

/**
 * Tap: a drop-in Pressable that sinks and dims while held and settles back, on the native
 * driver (the UI thread), so it answers even while the JS thread is busy. Same props and
 * layout as a Pressable: the transform is on the pressable itself, so nothing around it
 * moves. A `style` function gets `pressed` as usual. Under Reduce Motion there is no sink,
 * only the dim. The customer app's parts keep their own press (PressRow, PressScale).
 */
export function Tap({
  feel = 'card',
  style,
  onPressIn,
  onPressOut,
  disabled,
  children,
  ...props
}: Omit<PressableProps, 'style'> & {
  feel?: TapFeel;
  style?: PressableProps['style'];
}) {
  const reduce = useReduceMotion();
  const level = useRef(new Animated.Value(0)).current;
  const [pressed, setPressed] = useState(false);
  const styleIsFunction = typeof style === 'function';
  const to = (value: number) =>
    Animated.timing(level, {
      toValue: value,
      duration: value ? TAP_IN_MS : TAP_OUT_MS,
      easing: value ? Easing.out(Easing.quad) : EASE_SETTLE,
      useNativeDriver: true,
    }).start();
  const given = styleIsFunction ? style({ pressed, hovered: false } as never) : style;
  const flat = (StyleSheet.flatten(given as StyleProp<ViewStyle>) ?? {}) as ViewStyle;
  const rest = typeof flat.opacity === 'number' ? flat.opacity : 1;
  const feelOf = TAP_FEEL[disabled ? 'none' : feel];
  const own = Array.isArray(flat.transform) ? flat.transform : [];
  return (
    <AnimatedPressable
      {...props}
      disabled={disabled}
      onPressIn={(event) => {
        if (!disabled) to(1);
        if (styleIsFunction) setPressed(true);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        to(0);
        if (styleIsFunction) setPressed(false);
        onPressOut?.(event);
      }}
      style={[
        given,
        {
          opacity: level.interpolate({ inputRange: [0, 1], outputRange: [rest, rest * feelOf.opacity] }),
          transform: [...own, { scale: reduce ? 1 : level.interpolate({ inputRange: [0, 1], outputRange: [1, feelOf.scale] }) }],
        },
      ]}
    >
      {children}
    </AnimatedPressable>
  );
}

/** Where a thing sits among its neighbours: what the pressable itself takes, so `flex: 1` still fills a row. */
const PLACEMENT = new Set([
  'flex',
  'flexGrow',
  'flexShrink',
  'flexBasis',
  'width',
  'minWidth',
  'maxWidth',
  'alignSelf',
  'margin',
  'marginTop',
  'marginBottom',
  'marginLeft',
  'marginRight',
  'marginHorizontal',
  'marginVertical',
  'position',
  'top',
  'left',
  'right',
  'bottom',
  'zIndex',
]);

/** A press's style, split: its place for the pressable, its look for the part that dips. */
function splitPlacement(style: StyleProp<ViewStyle>): { outer: ViewStyle; inner: ViewStyle } {
  const flat = (StyleSheet.flatten(style) ?? {}) as Record<string, unknown>;
  const outer: Record<string, unknown> = {};
  const inner: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(flat)) (PLACEMENT.has(key) ? outer : inner)[key] = value;
  return { outer: outer as ViewStyle, inner: inner as ViewStyle };
}
