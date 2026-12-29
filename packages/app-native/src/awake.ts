import * as Network from 'expo-network';
import { AppState } from 'react-native';

/**
 * "Look again": the app came back to the front, or the connection returned. Screens refresh then,
 * instead of asking the server all the time.
 */
const listeners = new Set<() => void>();
let started = false;
let last = 0;

function fire() {
  // Coming back to the front often also reports the network: once is enough.
  if (Date.now() - last < 1000) return;
  last = Date.now();
  for (const f of listeners) f();
}

function start() {
  if (started) return;
  started = true;
  let state = AppState.currentState;
  AppState.addEventListener('change', (next) => {
    if (next === 'active' && state !== 'active') fire();
    state = next;
  });
  let online: boolean | undefined;
  Network.addNetworkStateListener((s) => {
    const now = s.isConnected === true && s.isInternetReachable !== false;
    if (now && online === false) fire();
    online = now;
  });
}

export function onAwake(f: () => void): () => void {
  start();
  listeners.add(f);
  return () => void listeners.delete(f);
}

export const inFront = (): boolean => AppState.currentState !== 'background';

/** Runs `f` every `ms` while the app is in front. */
export function everyWhileInFront(ms: number, f: () => void): () => void {
  const timer = setInterval(() => {
    if (AppState.currentState === 'active') f();
  }, ms);
  return () => clearInterval(timer);
}
