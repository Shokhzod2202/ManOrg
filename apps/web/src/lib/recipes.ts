'use client';

import { type Schemas } from './api';

export type Recipe = Schemas['Recipe'];
export type RecipeSummary = Schemas['RecipeSummary'];
export type Run = Schemas['RecipeRun'];
export type RunTimer = Run['timers'][number];
export type Media = Schemas['RecipeMedia'];

/** 75 → "1:15", 3900 → "1:05:00". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
}

/** An amount for the batches, without needless decimals. */
export function amount(q: number | null | undefined, unit: string): string {
  if (q === null || q === undefined) return '';
  const n = Math.round(q * 100) / 100;
  return `${n.toLocaleString()}${unit ? ` ${unit}` : ''}`;
}

/** Seconds left on a timer, by the server's clock (offset = server time − this device's time). */
export function left(t: RunTimer, offsetMs: number): number {
  return (Date.parse(t.endsAt) - (Date.now() + offsetMs)) / 1000;
}

export const ringing = (t: RunTimer, offsetMs: number) => !t.dismissedAt && left(t, offsetMs) <= 0;
export const running = (t: RunTimer, offsetMs: number) => !t.dismissedAt && left(t, offsetMs) > 0;

/**
 * Decided 2026-11-30: what needs the cook first, across every recipe cooking at once.
 * 0: a timer rang. 1: the current step has no timer counting (it waits for hands), longest
 * waiting first. 2: the current step's timer is counting, the soonest first.
 */
export function attention(run: Run, offsetMs: number): [number, number] {
  if (run.timers.some((t) => ringing(t, offsetMs))) return [0, 0];
  const onStep = run.timers.some((t) => t.step === run.stepIndex && running(t, offsetMs));
  if (!onStep) return [1, Date.parse(run.stepStartedAt)];
  const soonest = Math.min(
    ...run.timers.filter((t) => running(t, offsetMs)).map((t) => left(t, offsetMs)),
  );
  return [2, soonest];
}

export function byAttention(runs: Run[], offsetMs: number): Run[] {
  return [...runs].sort((a, b) => {
    const [ka, va] = attention(a, offsetMs);
    const [kb, vb] = attention(b, offsetMs);
    return ka - kb || va - vb;
  });
}

let audio: AudioContext | null = null;

/** Browsers allow sound only after a tap: call this from any button on the cooking screen. */
export function unlockSound() {
  try {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!audio && Ctx) audio = new Ctx();
    void audio?.resume();
  } catch {
    // No sound on this device; the screen still flashes.
  }
}

/** Three short beeps and a buzz: a timer rang. */
export function alarm() {
  try {
    navigator.vibrate?.([300, 150, 300, 150, 300]);
  } catch {
    // No vibration here.
  }
  if (!audio) return;
  const start = audio.currentTime;
  for (let i = 0; i < 3; i += 1) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'square';
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, start + i * 0.35);
    gain.gain.exponentialRampToValueAtTime(0.25, start + i * 0.35 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + i * 0.35 + 0.25);
    osc.connect(gain).connect(audio.destination);
    osc.start(start + i * 0.35);
    osc.stop(start + i * 0.35 + 0.3);
  }
}

type WakeLock = { release: () => Promise<void> };

/** Keeps the screen on while something is cooking (where the browser allows it). */
export async function keepAwake(): Promise<WakeLock | null> {
  try {
    const nav = navigator as unknown as {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLock> };
    };
    return (await nav.wakeLock?.request('screen')) ?? null;
  } catch {
    return null;
  }
}

/** A new step id for the editor. */
export const stepId = () => Math.random().toString(36).slice(2, 10);
