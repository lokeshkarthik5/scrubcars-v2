import { type ReactNode, useEffect, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, type StyleProp, View, type ViewStyle } from 'react-native';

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
