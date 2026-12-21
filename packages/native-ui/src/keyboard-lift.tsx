import { type ComponentRef, type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  type ScrollView,
  type StyleProp,
  TextInput,
  View,
  type ViewStyle,
} from 'react-native';

/**
 * The Android keyboard's height while it is up, else 0. Read from Keyboard's last event when
 * it mounts too: a page that opens with the keyboard already up (the code step after the
 * phone number) has to lift at once, and KeyboardAvoidingView only reacts to the next show.
 */
export function useAndroidKeyboardHeight(): number {
  const [height, setHeight] = useState(() =>
    Platform.OS === 'android' && Keyboard.isVisible() ? (Keyboard.metrics()?.height ?? 0) : 0
  );
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', (event) => setHeight(event.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}

/**
 * A page that keeps its boxes above the keyboard on Android too. Android draws edge to edge
 * now, so the window no longer shrinks for the keyboard and a box low on the page sat under
 * it: here the page gives up the keyboard's height at the bottom, and Android's scroll brings
 * the focused box into view. iOS is left as it was: a scroll there handles the keyboard itself
 * (automaticallyAdjustKeyboardInsets), and `ios="padding"` keeps a KeyboardAvoidingView for a
 * screen that had one (a sheet, the sign-in card, a docked Save).
 */
export function KeyboardLift({
  style,
  ios,
  children,
}: {
  style?: StyleProp<ViewStyle>;
  ios?: 'padding';
  children?: ReactNode;
}) {
  const keyboard = useAndroidKeyboardHeight();
  if (Platform.OS === 'android') return <View style={[style, { paddingBottom: keyboard }]}>{children}</View>;
  if (ios) {
    return (
      <KeyboardAvoidingView behavior={ios} style={style}>
        {children}
      </KeyboardAvoidingView>
    );
  }
  return <View style={style}>{children}</View>;
}

/**
 * On Android, scrolls the page's list so the focused box sits above the keyboard once it is up.
 * iOS does this itself (automaticallyAdjustKeyboardInsets); Android's list does not, even after
 * KeyboardLift has shortened the page. Pass the page's own scroll ref, or attach the one returned.
 * Only a box the keyboard hides moves. React Native's helper assumes the list starts at the top of the screen, so the list's own top
 * (under the header) goes in as the offset, plus a little air under the box.
 */
type ScrollRef = ComponentRef<typeof ScrollView>;

export function useKeyboardScroll(existing?: RefObject<ScrollRef | null>): RefObject<ScrollRef | null> {
  const own = useRef<ScrollRef | null>(null);
  const ref = existing ?? own;
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      // A beat for KeyboardLift's padding to shorten the page first.
      timer = setTimeout(() => {
        const input = TextInput.State.currentlyFocusedInput();
        const scroll = ref.current;
        const native = scroll?.getNativeScrollRef();
        if (!input || !scroll || !native) return;
        // Only when the box is hidden: one already above the keyboard stays where it is.
        input.measureInWindow((_ix, inputTop, _iw, inputHeight) => {
          const keyboardTop = Keyboard.metrics()?.screenY;
          if (keyboardTop == null || inputTop + inputHeight <= keyboardTop - 16) return;
          native.measureInWindow((_x, top) => {
            scroll.scrollResponderScrollNativeHandleToKeyboard(input, top + 24, true);
          });
        });
      }, 80);
    });
    return () => {
      sub.remove();
      if (timer) clearTimeout(timer);
    };
  }, [ref]);
  return ref;
}
