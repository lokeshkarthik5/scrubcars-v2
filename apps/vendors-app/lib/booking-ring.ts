import { type AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { Vibration } from 'react-native';

import { RING_VIBRATION } from './booking-ring-rules';

/**
 * The ring itself: assets/sounds/new_booking.wav (made by
 * scripts/make-booking-ring.ts) on a loop at full volume, and the vibration,
 * until stop(). One player for the app's life. iOS plays it in silent mode;
 * how loud is still the phone's media volume, which an app can't raise.
 * Anything the phone refuses (no audio session, say) leaves the vibration
 * and the screen, never an error.
 */
const SOUND = require('../assets/sounds/new_booking.wav');

let player: AudioPlayer | null = null;
let ringing = false;

/** True while the app is ringing: a new-booking push then makes no sound of its own. */
export const isRinging = () => ringing;

export async function startRinging() {
  if (ringing) return;
  ringing = true;
  Vibration.vibrate(RING_VIBRATION, true);
  try {
    await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'duckOthers', shouldPlayInBackground: false });
    if (!ringing) return;
    player ??= createAudioPlayer(SOUND);
    player.loop = true;
    player.volume = 1;
    player.play();
  } catch {
    // The vibration and the screen still ring.
  }
}

export function stopRinging() {
  if (!ringing) return;
  ringing = false;
  Vibration.cancel();
  try {
    player?.pause();
    void player?.seekTo(0).catch(() => undefined);
  } catch {
    // Nothing to stop.
  }
}
