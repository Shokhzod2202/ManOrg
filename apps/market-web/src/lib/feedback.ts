/**
 * Decided 2026-12-07 (owner): a read barcode beeps and vibrates, like a shop scanner. The sound
 * can be turned off on the camera and stays off on this device.
 *
 * Phones only play sound after a tap on the page, so the first tap (Tap to scan, or any tap)
 * wakes the sound up. Android vibrates; iPhone has no vibration for web pages, so there a hidden
 * system switch is flicked, which gives the same short tap of the phone on iOS 18 and later.
 */

const SOUND_KEY = 'haydar.store.scan-sound';
let audio: AudioContext | null = null;

export function soundOn(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setSoundOn(on: boolean): void {
  try {
    if (on) localStorage.removeItem(SOUND_KEY);
    else localStorage.setItem(SOUND_KEY, 'off');
  } catch {
    /* private mode: lasts for this page */
  }
  if (on) wakeSound();
}

/** Call from a tap. Creates or resumes the sound so a later beep can play. */
export function wakeSound(): void {
  try {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    audio ??= new Ctx();
    if (audio.state === 'suspended') void audio.resume();
  } catch {
    audio = null;
  }
}

/** Wake the sound on the next tap anywhere, for a camera that started without one. */
export function wakeSoundOnNextTap(): () => void {
  const once = () => wakeSound();
  window.addEventListener('pointerdown', once, { once: true, capture: true });
  return () => window.removeEventListener('pointerdown', once, { capture: true });
}

/** A short, bright scanner beep. */
function beep(): void {
  if (!audio || audio.state !== 'running') return;
  const t = audio.currentTime;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = 'square';
  osc.frequency.setValueAtTime(2300, t);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.12, t + 0.005);
  gain.gain.setValueAtTime(0.12, t + 0.08);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + 0.11);
}

function vibrate(): void {
  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate(60);
    return;
  }
  // iPhone (Safari 18+): toggling a switch control gives a system haptic tap.
  try {
    const label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.display = 'none';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    label.appendChild(input);
    document.body.appendChild(label);
    label.click();
    label.remove();
  } catch {
    /* no haptics here */
  }
}

/** A code was read: beep (unless turned off) and vibrate. */
export function scanned(): void {
  if (soundOn()) beep();
  vibrate();
}
