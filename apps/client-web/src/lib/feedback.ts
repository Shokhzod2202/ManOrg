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
    // Safari 16.4+: the beep is a short alert sound, not background music.
    const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
    if (session && session.type !== 'transient') session.type = 'transient';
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

/**
 * Decided 2026-12-10 (owner): the loudest clean beep the phone allows, shaped like a shop
 * scanner's: one bright tone near 2.9 kHz for 0.12 s with a sharp start. Two waves (a pure one for
 * body and a softened square one for bite) go through a compressor, so the beep is as loud as the
 * phone's volume allows without crackling.
 */
function beep(): void {
  if (!audio || audio.state !== 'running') return;
  const t = audio.currentTime;
  const end = t + 0.12;
  const out = audio.createDynamicsCompressor();
  out.threshold.setValueAtTime(-24, t);
  out.knee.setValueAtTime(0, t);
  out.ratio.setValueAtTime(12, t);
  out.attack.setValueAtTime(0, t);
  out.release.setValueAtTime(0.05, t);
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(1, t + 0.004);
  gain.gain.setValueAtTime(1, end - 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  const soft = audio.createBiquadFilter();
  soft.type = 'lowpass';
  soft.frequency.setValueAtTime(7000, t);
  const pure = audio.createOscillator();
  pure.type = 'sine';
  pure.frequency.setValueAtTime(2900, t);
  const bite = audio.createOscillator();
  bite.type = 'square';
  bite.frequency.setValueAtTime(2900, t);
  const biteLevel = audio.createGain();
  biteLevel.gain.setValueAtTime(0.35, t);
  pure.connect(gain);
  bite.connect(biteLevel).connect(soft).connect(gain);
  gain.connect(out).connect(audio.destination);
  for (const o of [pure, bite]) {
    o.start(t);
    o.stop(end + 0.01);
  }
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
