import { LinearGradient } from 'expo-linear-gradient';
import { type ReactNode, useRef } from 'react';
import { Animated, Easing, Pressable, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import { EASE_SETTLE, TAP_OUT_MS, useReduceMotion } from './motion';

import { T } from './text';
import { createStyles, useColors, useFinish } from './theme';
import { ctaGradient, FINISH_PRESSED_SCALE, redButtonGradient } from './tokens';

export type ButtonVariant = 'cta' | 'main' | 'hero' | 'outline' | 'quiet' | 'text' | 'danger-outline';
export type ButtonSize = 'md' | 'lg';

interface ScButtonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  /** The web's px-*: the inside padding of the pill. `style` pads outside it. */
  paddingX?: number;
  height?: number;
  disabled?: boolean;
  /** Why it can't be pressed yet, under it in grey. Only shown while disabled. */
  disabledReason?: string;
  onPress?: () => void;
  accessibilityLabel?: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** The sign-in card's disabled look, on the glass (disabled:bg-white/10). */
  glass?: boolean;
  backgroundColor?: string;
  labelColor?: string;
  /**
   * The garage app's red press (1.0.1): the red glow sits on its own layer and tightens
   * under the pill while it is held, and the dip settles back with no bounce. Off, the
   * button is exactly as before (the customer app passes nothing).
   */
  pressGlow?: boolean;
}

const HEIGHT: Record<ButtonSize, number> = { md: 52, lg: 56 };

const useStyles = createStyles((c) => ({
  full: { alignSelf: 'stretch' },
  mainShadow: {
    shadowColor: c.redFill,
    // 0 10px 22px -12px: iOS has no negative spread, so tighter and fainter.
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  finishShadow: {
    // 0 10px 24px -8px rgb(228 0 43 / 0.6)
    shadowColor: '#E4002B',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.55,
    shadowRadius: 12,
  },
  finishHighlight: { backgroundColor: 'rgba(255,255,255,0.35)' },
  clip: { overflow: 'hidden' },
  highlight: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  reason: { alignItems: 'center' },
  reasonFull: { alignSelf: 'stretch', alignItems: 'center' },
  reasonText: { marginTop: 6 },
  glow: { position: 'absolute', top: 2, bottom: 0, left: 10, right: 10, borderRadius: 999, backgroundColor: c.redFill },
}));

/**
 * ScButton (packages/ui/src/sc/button.tsx): the pill family. `main` and `hero` are the
 * screen's one red action, `cta` the sign-in's flat red, `outline` and `quiet` the
 * others. The red fill and its white label are the same in both themes.
 */
export function ScButton({
  variant = 'main',
  size = 'md',
  fullWidth = true,
  paddingX,
  height,
  disabled = false,
  disabledReason,
  onPress,
  accessibilityLabel,
  children,
  style,
  glass,
  backgroundColor,
  labelColor,
  pressGlow = false,
}: ScButtonProps) {
  const colors = useColors();
  const styles = useStyles();
  const { on: finish } = useFinish();
  const reduce = useReduceMotion();
  // A soft press: the pill dips and dims with a quick spring while held, and springs back.
  const press = useRef(new Animated.Value(0)).current;
  const pressTo = (value: number) =>
    pressGlow
      ? Animated.timing(press, {
          toValue: value,
          duration: value ? 90 : TAP_OUT_MS,
          easing: value ? Easing.out(Easing.quad) : EASE_SETTLE,
          useNativeDriver: true,
        }).start()
      : Animated.spring(press, { toValue: value, useNativeDriver: true, speed: 50, bounciness: value === 0 ? 6 : 0 }).start();
  const red = variant === 'main' || variant === 'hero';
  const greyed = disabled && (Boolean(disabledReason) || red || variant === 'cta');
  const gradient = red && !disabled;
  const label = labelColor
    ? labelColor
    : greyed
      ? colors.textSecondary
      : disabled
        ? colors.textMuted
        : variant === 'danger-outline'
          ? colors.error
          : red || variant === 'cta'
            ? colors.white
            : colors.textPrimary;

  const box: ViewStyle = {
    height: height ?? (variant === 'cta' || variant === 'hero' ? 52 : variant === 'quiet' ? 44 : HEIGHT[size]),
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: paddingX ?? (backgroundColor ? 16 : variant === 'text' ? 12 : 24),
    ...(greyed
      ? { backgroundColor: glass ? 'rgba(255,255,255,0.1)' : colors.surfaceElevated }
      : variant === 'cta'
        ? { backgroundColor: colors.redFill }
        : variant === 'outline'
          ? { borderWidth: 1, borderColor: disabled ? colors.border : colors.outlineStrong }
          : variant === 'quiet'
            ? { borderWidth: 1, borderColor: colors.stroke, backgroundColor: colors.disc }
            : variant === 'danger-outline'
              ? { borderWidth: 1, borderColor: disabled ? colors.border : colors.warningFill }
              : {}),
    ...(backgroundColor ? { backgroundColor, borderWidth: 0 } : {}),
  };

  const button = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      onPressIn={() => {
        if (!disabled) pressTo(1);
      }}
      onPressOut={() => pressTo(0)}
      style={[fullWidth && styles.full, gradient && !pressGlow && (finish ? styles.finishShadow : styles.mainShadow), style]}
    >
      {gradient && pressGlow ? (
        // The glow on its own layer, so it can tighten on the native driver while held.
        <Animated.View
          pointerEvents="none"
          style={[
            styles.glow,
            finish ? styles.finishShadow : styles.mainShadow,
            {
              opacity: press.interpolate({ inputRange: [0, 1], outputRange: [1, 0.5] }),
              transform: [{ scaleX: press.interpolate({ inputRange: [0, 1], outputRange: [1, reduce ? 1 : 0.9] }) }, { scaleY: press.interpolate({ inputRange: [0, 1], outputRange: [1, reduce ? 1 : 0.86] }) }],
            },
          ]}
        />
      ) : null}
      <Animated.View
        style={[
          box,
          gradient && styles.clip,
          {
            opacity: press.interpolate({ inputRange: [0, 1], outputRange: [1, pressGlow ? 0.94 : 0.82] }),
            transform: [{ scale: press.interpolate({ inputRange: [0, 1], outputRange: [1, reduce ? 1 : FINISH_PRESSED_SCALE] }) }],
          },
        ]}
      >
        {gradient ? (
          <>
            {finish ? (
              // The finish's solid red, top to bottom, as .finish sets --gradient-cta.
              <LinearGradient
                {...redButtonGradient}
                colors={[...redButtonGradient.colors]}
                locations={[...redButtonGradient.locations]}
                style={StyleSheet.absoluteFill}
              />
            ) : (
              <LinearGradient
                {...ctaGradient}
                colors={[...ctaGradient.colors]}
                locations={[...ctaGradient.locations]}
                style={StyleSheet.absoluteFill}
              />
            )}
            {/* inset 0 1px 0 rgba(255,255,255,0.22); 0.35 under the finish */}
            <View style={[styles.highlight, finish && styles.finishHighlight]} />
          </>
        ) : null}
        {typeof children === 'string' ? <Label color={label}>{children}</Label> : children}
      </Animated.View>
    </Pressable>
  );

  if (!(disabled && disabledReason)) return button;
  return (
    <View style={fullWidth ? styles.reasonFull : styles.reason}>
      {button}
      <T size={13} lh={18} color={colors.textSecondary} align="center" style={styles.reasonText}>
        {disabledReason}
      </T>
    </View>
  );
}

/** The words on a button, when they sit beside an icon. */
export function Label({ children, color }: { children: ReactNode; color?: string }) {
  return (
    <T size={15} weight={600} lh={20} color={color}>
      {children}
    </T>
  );
}
