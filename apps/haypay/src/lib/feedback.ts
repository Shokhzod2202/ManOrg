import BEEP from '../../assets/beep.wav';
import { type AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { db } from './db';

/** A read barcode beeps and taps in the hand, like a shop scanner. The beep can be turned off. */
const KEY = 'beep.off';
let player: AudioPlayer | null = null;

export const soundOn = (): boolean => db.get(KEY) === null;
export const setSoundOn = (on: boolean): void => db.set(KEY, on ? null : '1');

function beep() {
  try {
    if (!player) {
      // A short sound over the person's music; it follows the phone's silent switch.
      void setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }).catch(
        () => undefined,
      );
      player = createAudioPlayer(BEEP);
    }
    void player.seekTo(0);
    player.play();
  } catch {
    player = null;
  }
}

export function scanned(): void {
  if (soundOn()) beep();
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
}
export const good = (): void =>
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
export const bad = (): void =>
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
