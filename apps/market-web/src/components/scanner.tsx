'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import {
  cameraPermission,
  canUseCamera,
  type Detector,
  isIos,
  isRepeat,
  loadDetector,
} from '../lib/barcode';

declare global {
  interface Window {
    /** Set by the Haydar Store phone app (apps/market-mobile), which scans with the camera. */
    HaydarNative?: { scanner?: boolean };
    ReactNativeWebView?: { postMessage: (data: string) => void };
  }
}

const OK_KEY = 'haydar.store.camera-ok';
const TIP_KEY = 'haydar.store.camera-tip';
function remember(key: string) {
  try {
    localStorage.setItem(key, '1');
  } catch {
    /* private mode: nothing to remember */
  }
}
function remembered(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

type CamState = 'idle' | 'starting' | 'on' | 'denied' | 'none' | 'error';

/**
 * The camera with a scan frame. It asks for the camera once, keeps it on while it is shown (so a
 * second item never asks again), turns it off when the page is hidden, and reads codes until
 * closed. The same code held in front of it counts once.
 */
function Camera({
  onCode,
  continuous,
  autoStart,
  onClose,
}: {
  onCode: (code: string) => void;
  continuous: boolean;
  /** `allowed`: start only if the camera is already allowed. `now`: the person just asked. */
  autoStart: 'allowed' | 'now';
  onClose?: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const run = useRef(0);
  const last = useRef<{ code: string; at: number } | null>(null);
  const wanted = useRef(false);
  const [state, setState] = useState<CamState>('idle');
  const [torch, setTorch] = useState<boolean | null>(null);
  const [hit, setHit] = useState<string | null>(null);
  const [tip, setTip] = useState(false);
  const report = useRef(onCode);
  report.current = onCode;

  const stop = useCallback(() => {
    run.current += 1;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setTorch(null);
  }, []);

  const start = useCallback(async () => {
    const id = ++run.current;
    wanted.current = true;
    setState('starting');
    const before = await cameraPermission();
    let detector: Detector;
    try {
      const [s, d] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        }),
        loadDetector(),
      ]);
      if (id !== run.current) {
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = s;
      detector = d;
      const v = video.current;
      if (!v) return;
      v.srcObject = s;
      await v.play().catch(() => undefined);
      const track = s.getVideoTracks()[0];
      const caps = (track?.getCapabilities?.() ?? {}) as { torch?: boolean };
      setTorch(caps.torch ? false : null);
      setState('on');
      remember(OK_KEY);
      // Safari asks again on each visit unless the site is set to Allow; say how, once.
      if (before !== 'granted' && isIos() && !remembered(TIP_KEY)) setTip(true);
    } catch (e) {
      if (id !== run.current) return;
      stop();
      const name = (e as { name?: string }).name;
      setState(
        name === 'NotAllowedError' || name === 'SecurityError'
          ? 'denied'
          : name === 'NotFoundError' || name === 'OverconstrainedError'
            ? 'none'
            : 'error',
      );
      return;
    }
    while (id === run.current) {
      const v = video.current;
      if (v && v.readyState >= 2) {
        const found = await detector.detect(v).catch(() => []);
        const code = found[0]?.rawValue?.trim();
        const now = Date.now();
        if (code && id === run.current && !isRepeat(last.current, code, now)) {
          last.current = { code, at: now };
          navigator.vibrate?.(40);
          setHit(code);
          report.current(code);
          if (!continuous) {
            stop();
            return;
          }
        } else if (code) last.current = { code, at: now };
      }
      await new Promise((r) => setTimeout(r, 120));
    }
  }, [continuous, stop]);

  // Start by itself only when the camera is already allowed: no question pops up unasked.
  useEffect(() => {
    let live = true;
    void (async () => {
      if (autoStart === 'now') return void start();
      const p = await cameraPermission();
      if (live && (p === 'granted' || (p === 'unknown' && remembered(OK_KEY)))) void start();
    })();
    return () => {
      live = false;
    };
  }, [autoStart, start]);

  // Off while the page is hidden (the green light goes out), back on when it returns.
  useEffect(() => {
    const vis = () => {
      if (document.hidden) {
        if (stream.current) stop();
      } else if (wanted.current && !stream.current) void start();
    };
    document.addEventListener('visibilitychange', vis);
    return () => {
      document.removeEventListener('visibilitychange', vis);
      wanted.current = false;
      stop();
    };
  }, [start, stop]);

  useEffect(() => {
    if (!hit) return;
    const t = setTimeout(() => setHit(null), 1400);
    return () => clearTimeout(t);
  }, [hit]);

  const idle = state === 'idle' || state === 'denied' || state === 'none' || state === 'error';
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className={`cam${hit ? ' cam-hit' : ''}`} data-testid="camera" data-state={state}>
        <video ref={video} muted playsInline autoPlay hidden={idle} />
        {idle ? (
          <button type="button" className="cam-start" onClick={() => void start()}>
            <Icon name="camera" size={34} />
            <b>{state === 'idle' ? 'Tap to scan' : 'Try the camera again'}</b>
            <span className="small">
              {state === 'idle'
                ? 'Point the camera at a barcode. It reads it by itself.'
                : state === 'none'
                  ? 'No camera was found on this device.'
                  : state === 'error'
                    ? 'The camera could not start. Close other apps using it and try again.'
                    : 'The camera is blocked for this site.'}
            </span>
          </button>
        ) : (
          <>
            <div className="cam-frame" aria-hidden>
              <span className="cam-line" />
            </div>
            <span className="cam-caption" role="status">
              {state === 'starting'
                ? 'Starting the camera…'
                : hit
                  ? `✓ ${hit}`
                  : 'Point at a barcode'}
            </span>
            {torch !== null ? (
              <button
                type="button"
                className="cam-btn cam-torch"
                aria-pressed={torch}
                onClick={async () => {
                  const t = stream.current?.getVideoTracks()[0];
                  if (!t) return;
                  await t
                    .applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] })
                    .catch(() => undefined);
                  setTorch(!torch);
                }}
              >
                {torch ? 'Light off' : 'Light'}
              </button>
            ) : null}
          </>
        )}
        {onClose ? (
          <button
            type="button"
            className="cam-btn cam-close"
            aria-label="Close the camera"
            onClick={onClose}
          >
            ✕
          </button>
        ) : null}
      </div>
      {state === 'denied' ? (
        <div className="notice small">
          {isIos() ? (
            <>
              To allow it: tap <b>aA</b> in Safari’s address bar → <b>Website Settings</b> →{' '}
              <b>Camera</b> → <b>Allow</b>. Then tap Try again.
            </>
          ) : (
            <>
              To allow it: tap the icon left of the address → <b>Permissions</b> (or Site settings)
              → <b>Camera</b> → <b>Allow</b>. Then tap Try again.
            </>
          )}
        </div>
      ) : null}
      {tip ? (
        <div className="notice small row between" style={{ alignItems: 'flex-start' }}>
          <span>
            So Safari stops asking each visit: tap <b>aA</b> in the address bar →{' '}
            <b>Website Settings</b> → <b>Camera</b> → <b>Allow</b>.
          </span>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              remember(TIP_KEY);
              setTip(false);
            }}
          >
            Got it
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Barcode input everywhere in the store app. A USB or Bluetooth scanner, or typing, works in the
 * field. `live` (the Scan tab) shows the camera on the page and keeps reading item after item;
 * elsewhere the camera button opens a full-screen scanner that closes on the first code.
 */
export function Scanner({
  onCode,
  live = false,
}: {
  onCode: (code: string) => void;
  live?: boolean;
}) {
  const [sheet, setSheet] = useState(false);
  const [typed, setTyped] = useState('');
  const [native, setNative] = useState(false);
  const [camera, setCamera] = useState(false);

  useEffect(() => {
    setNative(Boolean(window.HaydarNative?.scanner && window.ReactNativeWebView));
    setCamera(canUseCamera());
  }, []);

  // The phone app hands back the code it read as an event (apps/market-mobile/src/bridge.ts).
  useEffect(() => {
    if (!native) return;
    const got = (e: Event) => {
      const code = (e as CustomEvent<unknown>).detail;
      if (typeof code === 'string') onCode(code);
    };
    window.addEventListener('haydar:barcode', got);
    return () => window.removeEventListener('haydar:barcode', got);
  }, [native, onCode]);

  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSheet(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet]);

  const openCamera = () => {
    if (native) window.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'scan' }));
    else setSheet(true);
  };
  const find = () => {
    if (typed.trim()) onCode(typed.trim());
    setTyped('');
  };
  const showButton = native || (camera && !live);

  return (
    <div className="stack">
      {live && camera && !native ? <Camera onCode={onCode} continuous autoStart="allowed" /> : null}
      {live && native ? (
        <button type="button" className="cam-start-big" onClick={openCamera}>
          <Icon name="camera" size={30} /> Scan with the camera
        </button>
      ) : null}
      {/* Not a form: the scanner sits inside other forms. Enter (or a USB scanner) finds the code. */}
      <div className="row">
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            find();
          }}
          placeholder={live && camera ? 'Or type a barcode' : 'Scan or type a barcode'}
          inputMode="numeric"
          enterKeyHint="search"
          aria-label="Barcode"
          style={{ flex: 1, minWidth: 0 }}
        />
        <button type="button" className="ghost" onClick={find}>
          Find
        </button>
        {showButton ? (
          <button
            type="button"
            className="icon-btn cam-open"
            aria-label="Scan with the camera"
            onClick={openCamera}
            data-testid="scan-camera"
          >
            <Icon name="camera" size={22} />
          </button>
        ) : null}
      </div>
      {sheet ? (
        <div className="cam-sheet" role="dialog" aria-modal="true" aria-label="Scan a barcode">
          <Camera
            onCode={(c) => {
              setSheet(false);
              onCode(c);
            }}
            continuous={false}
            autoStart="now"
            onClose={() => setSheet(false)}
          />
        </div>
      ) : null}
    </div>
  );
}
