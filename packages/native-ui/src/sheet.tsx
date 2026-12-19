import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Dimensions,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  type PanResponderGestureState,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ScButton } from './button';
import { androidGlassFill } from './glass-fill';
import { closesOnRelease, panelMayCapture, sheetOffset } from './sheet-drag';
import { Spinner } from './primitives';
import { useT } from './lang';
import { T } from './text';
import { createStyles, useColors, useFinish, useTheme } from './theme';
import { ToastHost } from './toast';

const DURATION = 220;

/** iOS drops a modal presented while another is going away: wait this long after closing one. */
export const AFTER_SHEET_MS = DURATION + 120;

/**
 * ScSheet (packages/ui/src/sc/modal.tsx): slides up from the edge over a dimmed,
 * lightly blurred page. Stays mounted through its exit, as the web's does.
 */
/** How far past its top (px) the list is pulled before letting go closes the sheet. */
const PULL_TO_CLOSE = 64;

export function ScSheet({
  open,
  onClose,
  children,
  dismissible = true,
  accessibilityLabel,
  horizontalPadding = 0,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  dismissible?: boolean;
  accessibilityLabel?: string;
  horizontalPadding?: number;
}) {
  const t = useT();
  const { scheme } = useTheme();
  const { on: finish, fx } = useFinish();
  // No blur on Android (glass-fill.ts): the sheet's glass is denser there so the page behind stays out of the words.
  const sheetFill = Platform.OS === 'android' ? androidGlassFill(fx.glassSheet) : fx.glassSheet;
  const styles = useStyles();
  const [visible, setVisible] = useState(open);
  const progress = useRef(new Animated.Value(0)).current;
  const height = Dimensions.get('window').height;
  const insets = useSafeAreaInsets();

  if (open && !visible) setVisible(true);

  // Swipe down to close: from the handle, or from anywhere on the panel while its list sits at
  // the top. Past 80 px (or a quick flick) it closes; short of that it springs back.
  const drag = useRef(new Animated.Value(0)).current;
  const scrollTop = useRef(0);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const canDrag = useRef(dismissible);
  canDrag.current = dismissible;
  // The finger's dy when the sheet took the drag: it moves by the travel after that (B3).
  const origin = useRef(0);
  // Android: whether the list sat at its top when the current finger went down.
  const atTopOnDown = useRef(false);
  const handlers = {
    onPanResponderMove: (_e: unknown, g: PanResponderGestureState) => drag.setValue(sheetOffset(g.dy, origin.current)),
    onPanResponderRelease: (_e: unknown, g: PanResponderGestureState) => {
      if (closesOnRelease(g.dy, origin.current, g.vy)) closeRef.current();
      else Animated.spring(drag, { toValue: 0, useNativeDriver: true, speed: 30, bounciness: 4 }).start();
    },
    onPanResponderTerminate: () =>
      Animated.spring(drag, { toValue: 0, useNativeDriver: true, speed: 30, bounciness: 4 }).start(),
  };
  // The handle row claims its touch outright. iOS hands a touch inside the list to the
  // native scroller first, so there the list's own pull past its top closes instead (below).
  const handlePan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => {
        origin.current = 0;
        return canDrag.current;
      },
      ...handlers,
    })
  ).current;
  // Android: a downward drag on the panel, only when the list was already at its top as the
  // finger went down. Scrolling the list back up to its top mid-drag stays a scroll.
  const panelPan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponderCapture: () => {
        atTopOnDown.current = scrollTop.current <= 0;
        return false;
      },
      onMoveShouldSetPanResponderCapture: (_e, g) => {
        const take = panelMayCapture({
          canDrag: canDrag.current,
          atTopOnDown: atTopOnDown.current,
          scrollTop: scrollTop.current,
          dy: g.dy,
          dx: g.dx,
        });
        if (take) origin.current = g.dy;
        return take;
      },
      ...handlers,
    })
  ).current;

  useEffect(() => {
    if (open) {
      drag.setValue(0);
      Animated.timing(progress, { toValue: 1, duration: DURATION, useNativeDriver: true }).start();
    } else if (visible) {
      Animated.timing(progress, { toValue: 0, duration: DURATION, useNativeDriver: true }).start(() =>
        setVisible(false)
      );
    }
  }, [open, visible, progress, drag]);

  if (!visible) return null;

  return (
    <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={() => {
        if (dismissible) onClose();
      }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.fill}>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: progress }]}>
          <BlurView intensity={8} tint={scheme} style={StyleSheet.absoluteFill} />
          <Pressable
            accessibilityLabel={t('Close')}
            style={[StyleSheet.absoluteFill, styles.backdrop]}
            onPress={() => dismissible && onClose()}
          />
        </Animated.View>
        <View style={styles.end} pointerEvents="box-none">
          <Animated.View
            {...(Platform.OS === 'android' ? panelPan.panHandlers : {})}
            accessibilityViewIsModal
            accessibilityLabel={accessibilityLabel}
            style={[
              styles.panel,
              finish && [styles.glassPanel, { borderColor: fx.glassEdge }],
              { maxHeight: height * 0.88 },
              {
                transform: [
                  { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [height * 0.5, 0] }) },
                  { translateY: drag },
                ],
              },
            ]}
          >
            {finish ? (
              // Every sheet of the customer app is glass (finish.css .sc-sheet): the page
              // shows through it, blurred, under the heavier glass that keeps words legible.
              <>
                <BlurView pointerEvents="none" intensity={50} tint={fx.glassTint} style={StyleSheet.absoluteFill} />
                <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: sheetFill }]} />
                <LinearGradient pointerEvents="none" colors={[...fx.glassWash] as [string, string]} style={StyleSheet.absoluteFill} />
              </>
            ) : null}
            <View {...handlePan.panHandlers} style={styles.handleRow}>
              <View style={styles.handle} />
            </View>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              // iOS: the list stretches past its top, and let go far enough down it closes.
              bounces={Platform.OS === 'ios' && dismissible}
              alwaysBounceVertical={Platform.OS === 'ios' && dismissible}
              scrollEventThrottle={32}
              onScroll={(e) => {
                scrollTop.current = e.nativeEvent.contentOffset.y;
              }}
              onScrollEndDrag={(e) => {
                if (canDrag.current && e.nativeEvent.contentOffset.y < -PULL_TO_CLOSE) closeRef.current();
              }}
              contentContainerStyle={{ paddingHorizontal: horizontalPadding, paddingBottom: Math.max(24, insets.bottom + 8) }}
            >
              {children}
            </ScrollView>
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
      <ToastHost />
    </Modal>
  );
}

/** ScModal: the centred dialog (the photo viewer). */
export function ScModal({
  open,
  onClose,
  children,
  dismissible = true,
  accessibilityLabel,
  flush = false,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  dismissible?: boolean;
  accessibilityLabel?: string;
  /** No inner padding: the content runs to the panel's edge (the quick look's photo). */
  flush?: boolean;
}) {
  const t = useT();
  const styles = useStyles();
  const { on: finish, fx } = useFinish();
  // No blur on Android (glass-fill.ts): the sheet's glass is denser there so the page behind stays out of the words.
  const sheetFill = Platform.OS === 'android' ? androidGlassFill(fx.glassSheet) : fx.glassSheet;
  if (!open) return null;
  return (
    <Modal
      transparent
      visible
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (dismissible) onClose();
      }}
    >
      <Pressable
        accessibilityLabel={t('Close')}
        style={[StyleSheet.absoluteFill, styles.modalBackdrop]}
        onPress={() => dismissible && onClose()}
      />
      <View style={styles.modalCentre} pointerEvents="box-none">
        <View
          accessibilityViewIsModal
          accessibilityLabel={accessibilityLabel}
          style={[styles.modalPanel, finish && [styles.modalGlass, { borderColor: fx.glassEdge }], flush && styles.modalFlush]}
        >
          {finish ? (
            <>
              <BlurView pointerEvents="none" intensity={50} tint={fx.glassTint} style={StyleSheet.absoluteFill} />
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: sheetFill }]} />
              <LinearGradient pointerEvents="none" colors={[...fx.glassWash] as [string, string]} style={StyleSheet.absoluteFill} />
            </>
          ) : null}
          {children}
        </View>
      </View>
      <ToastHost />
    </Modal>
  );
}

/** ConfirmSheet, 'light' and 'firm' levels: closing after the action is the caller's. */
export function ConfirmSheet({
  open,
  onClose,
  onConfirm,
  level,
  title,
  body,
  confirmLabel,
  cancelLabel,
  busy = false,
  error,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  level: 'light' | 'firm';
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  /** Why it didn't work, shown in the sheet: a caller keeps it open and sets this. */
  error?: string;
}) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const [pending, setPending] = useState(false);
  const working = busy || pending;
  const confirm = async () => {
    if (working) return;
    setPending(true);
    try {
      await onConfirm();
    } catch {
      // A rejected onConfirm is the caller's to explain.
    } finally {
      setPending(false);
    }
  };

  return (
    <ScSheet open={open} onClose={onClose} dismissible={!working} accessibilityLabel={title}>
      <View style={styles.confirm}>
        <T size={17} weight={600}>
          {title}
        </T>
        {body ? (
          <View style={styles.confirmBody}>
            {typeof body === 'string' ? (
              <T size={14} lh={20} color={colors.textSecondary}>
                {body}
              </T>
            ) : (
              body
            )}
          </View>
        ) : null}
        {error ? (
          <T accessibilityRole="alert" size={14} lh={19} color={colors.error} style={styles.confirmError}>
            {error}
          </T>
        ) : null}
        <View style={styles.confirmActions}>
          <ScButton
            variant={level === 'light' ? 'main' : 'danger-outline'}
            onPress={() => void confirm()}
            disabled={working}
          >
            <View style={styles.confirmLabel}>
              {working ? <Spinner size={16} color={colors.textMuted} /> : null}
              <T
                size={15}
                weight={600}
                lh={20}
                color={working ? colors.textMuted : level === 'light' ? colors.white : colors.error}
              >
                {confirmLabel}
              </T>
            </View>
          </ScButton>
          <ScButton variant="outline" onPress={onClose} disabled={working}>
            {cancelLabel ?? t('Keep it')}
          </ScButton>
        </View>
      </View>
    </ScSheet>
  );
}

const useStyles = createStyles((c) => ({
  fill: { flex: 1 },
  modalBackdrop: { backgroundColor: c.sheetBackdrop },
  modalCentre: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  modalPanel: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.canvas,
    paddingHorizontal: 12,
    paddingTop: 16,
    paddingBottom: 20,
  },
  modalGlass: { overflow: 'hidden', borderRadius: 26, backgroundColor: 'transparent' },
  modalFlush: { paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0, overflow: 'hidden' },
  end: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { backgroundColor: c.sheetBackdrop },
  panel: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderColor: c.border,
    backgroundColor: c.canvas,
  },
  glassPanel: {
    overflow: 'hidden',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    backgroundColor: 'transparent',
  },
  handleRow: { alignItems: 'center', paddingVertical: 14 },
  handle: { width: 36, height: 4, borderRadius: 999, backgroundColor: c.border },
  confirm: { paddingHorizontal: 20, paddingTop: 4 },
  confirmBody: { marginTop: 8 },
  confirmError: { marginTop: 16 },
  confirmActions: { marginTop: 20, gap: 10 },
  confirmLabel: { flexDirection: 'row', alignItems: 'center', gap: 8 },
}));
