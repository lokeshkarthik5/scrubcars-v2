import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, type StyleProp, View, type ViewStyle } from 'react-native';

/**
 * A page that keeps its boxes above the keyboard on Android too. iOS already does it in the
 * scroll (automaticallyAdjustKeyboardInsets, iOS only). Android draws edge to edge now, so the
 * window no longer shrinks for the keyboard and a box low on the page sat under it: here the
 * page gives up the keyboard's height, and Android's scroll brings the focused box into view.
 * Where a phone still shrinks the window itself, the page already clears the keyboard and this
 * takes nothing off.
 */
export function KeyboardLift({ style, children }: { style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  if (Platform.OS !== 'android') return <View style={style}>{children}</View>;
  return (
    <KeyboardAvoidingView behavior="height" style={style}>
      {children}
    </KeyboardAvoidingView>
  );
}
