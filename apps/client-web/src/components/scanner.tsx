'use client';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import {
  cameraPermission,
  canUseCamera,
  confirmed,
  COOLDOWN_MS,
  fitScale,
  frameInPicture,
  stale,
  type Doubt,
  weigh,
  isAndroid,
  isInstalled,
  isIos,
  isRepeat,
  loadReader,
  type Reader,
} from '../lib/barcode';
import { scanned, setSoundOn, soundOn, wakeSound, wakeSoundOnNextTap } from '../lib/feedback';
import { t } from '../lib/i18n';
import { PHOTO_MAX_PX, PHOTO_QUALITY, type ScanMeta, TYPED } from '../lib/unregistered-report';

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

/** Every this many reads, the whole picture is read too (turned as well). */
const WIDE_EVERY = 4;
/** Shortest time between two reads (about 25 a second; a slow read simply waits for itself). */
const READ_EVERY_MS = 40;

/** How to allow the camera, for the phone and the way the app was opened. */
/**
 * Whether the camera has a light the page can turn on. Android phones often report it only a
 * moment after the camera starts, or only once asked for photo settings, so look a few times.
 */
async function hasLight(track: MediaStreamTrack): Promise<boolean> {
  type PhotoCaps = { fillLightMode?: string[] };
  const Capture = (
    window as unknown as {
      ImageCapture?: new (t: MediaStreamTrack) => { getPhotoCapabilities(): Promise<PhotoCaps> };
    }
  ).ImageCapture;
  for (const wait of [300, 1000, 2000]) {
    await new Promise((r) => setTimeout(r, wait));
    if (track.readyState !== 'live') return false;
    if ((track.getCapabilities?.() as { torch?: boolean } | undefined)?.torch) return true;
    if (Capture) {
      const photo = await new Capture(track).getPhotoCapabilities().catch(() => null);
      if ((track.getCapabilities?.() as { torch?: boolean } | undefined)?.torch) return true;
      if (photo?.fillLightMode?.includes('flash')) return true;
    }
  }
  return false;
}

/** This site's address as Chrome lists it under Site settings. */
function site(): string {
  return typeof window === 'undefined' ? t('this site') : window.location.hostname;
}

function AllowCamera({ detail }: { detail: string | null }) {
  const system = /system/i.test(detail ?? '');
  return (
    <div className="notice small stack" style={{ gap: 6 }} data-testid="allow-camera">
      {isAndroid() ? (
        system ? (
          <span>
            {t('Your phone has turned the camera off for')} <b>{t('Chrome')}</b>
            {t('. Open the phone’s')} <b>{t('Settings')}</b> → <b>{t('Apps')}</b> →{' '}
            <b>{t('Chrome')}</b> → <b>{t('Permissions')}</b> → <b>{t('Camera')}</b> →{' '}
            <b>{t('Allow only while using the app')}</b>
            {t('. Then come back and tap Try again.')}
          </span>
        ) : (
          <>
            <span>{t('The camera is off for this app. Check these, then tap Try again:')}</span>
            <span>
              {t('1. Phone')} <b>{t('Settings')}</b> → <b>{t('Apps')}</b> → <b>{t('Chrome')}</b> →{' '}
              <b>{t('Permissions')}</b> → <b>{t('Camera')}</b> →{' '}
              <b>{t('Allow only while using the app')}</b>
              {t(
                '. (The installed Haydar Store uses Chrome’s camera, so its own App info shows no camera.)',
              )}
            </span>
            <span>
              {t('2. In')} <b>{t('Chrome')}</b>: <b>⋮</b> → <b>{t('Settings')}</b> →{' '}
              <b>{t('Site settings')}</b> → <b>{t('Camera')}</b> {t('→ make sure')} <b>{site()}</b>{' '}
              {t('is not blocked.')}
            </span>
            <span>
              {t('3. Still no question? Chrome stops asking after it was closed a few times. In')}{' '}
              <b>{t('Chrome')}</b>: <b>⋮</b> → <b>{t('Settings')}</b> → <b>{t('Site settings')}</b>{' '}
              → <b>{t('All sites')}</b> → <b>{site()}</b> → <b>{t('Clear & reset')}</b>
              {t(
                '. Then close this app fully and open it again. (You will need to sign in again.)',
              )}
            </span>
          </>
        )
      ) : isIos() ? (
        isInstalled() ? (
          <span>
            {t('Open the iPhone’s')} <b>{t('Settings')}</b> → <b>{t('Apps')}</b> →{' '}
            <b>{t('Safari')}</b> → <b>{t('Camera')}</b> → <b>{t('Allow')}</b>
            {t('. Then come back and tap Try again.')}
          </span>
        ) : (
          <span>
            {t('Tap')} <b>{t('aA')}</b> {t('in Safari’s address bar →')}{' '}
            <b>{t('Website Settings')}</b> → <b>{t('Camera')}</b> → <b>{t('Allow')}</b>
            {t('. Then tap Try again.')}
          </span>
        )
      ) : (
        <span>
          {t('Tap the icon left of the address →')} <b>{t('Site settings')}</b> →{' '}
          <b>{t('Camera')}</b> → <b>{t('Allow')}</b>
          {t('. Then tap Try again.')}
        </span>
      )}
      {detail ? <span className="muted">{t('Phone says: {detail}', { detail })}</span> : null}
    </div>
  );
}

/**
 * The camera with a scan frame. It asks for the camera once, keeps it on while it is shown (so a
 * second item never asks again), turns it off when the page is hidden, and reads codes until
 * closed. The same code held in front of it counts once. A read code beeps and vibrates.
 * `continuous` (the Scan tab, decided 2026-12-12): after a read it waits COOLDOWN_MS and reads
 * the next item by itself, like a shop scanner; no tap in between.
 * Each read comes with a small copy of the scan frame at that moment, made into a photo only if
 * the store turns out not to have the code (decided 2026-12-12, reports to the store's admins).
 */
function Camera({
  onCode,
  continuous,
  autoStart,
  onClose,
  onBlocked,
  known,
}: {
  onCode: (code: string, meta: ScanMeta) => void;
  continuous: boolean;
  /** Told whether the camera cannot be used (not allowed, none there, or it will not start). */
  onBlocked?: (blocked: boolean) => void;
  /**
   * Decided 2026-12-19: whether the store has a code (undefined: cannot tell). A code it does not
   * have is held a moment while reading goes on, so a misread never shows as "not in the list".
   */
  known?: (code: string) => boolean | undefined;
  /** `allowed`: start only if the camera is already allowed. `now`: the person just asked. */
  autoStart: 'allowed' | 'now';
  onClose?: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const rects = useRef<{ f: DOMRect | null; r: DOMRect; at: number } | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const run = useRef(0);
  const last = useRef<{ code: string; at: number } | null>(null);
  /** The code read just before, waiting for a second matching read. */
  const seen = useRef<{ code: string; at: number } | null>(null);
  /** After a read on the Scan tab, nothing is read until this time (performance.now()). */
  const holdUntil = useRef(0);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wanted = useRef(false);
  const [state, setState] = useState<CamState>('idle');
  const [detail, setDetail] = useState<string | null>(null);
  const [torch, setTorch] = useState<boolean | null>(null);
  const [sound, setSound] = useState(true);
  const [hit, setHit] = useState<string | null>(null);
  /** The green frame, shown while the cooldown after a read runs. */
  const [flash, setFlash] = useState(false);
  const [tip, setTip] = useState(false);
  const report = useRef(onCode);
  report.current = onCode;
  const knownRef = useRef(known);
  knownRef.current = known;
  /** An unknown code being held (decided 2026-12-19). */
  const doubt = useRef<Doubt | null>(null);
  const [doubting, setDoubting] = useState(false);

  useEffect(() => setSound(soundOn()), []);
  useEffect(() => () => void (flashTimer.current && clearTimeout(flashTimer.current)), []);

  const stop = useCallback(() => {
    run.current += 1;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setTorch(null);
  }, []);

  /** The part of the current picture to read, drawn small enough to read fast. */
  const grab = useCallback((v: HTMLVideoElement, wide: boolean): HTMLCanvasElement | null => {
    const pic = { width: v.videoWidth, height: v.videoHeight };
    if (!pic.width || !pic.height) return null;
    let box = { x: 0, y: 0, w: pic.width, h: pic.height };
    // Where the frame sits on screen changes only on resize or scroll; measuring it every read
    // would make the phone lay out the page again each time.
    const now = performance.now();
    if (!rects.current || now - rects.current.at > 500)
      rects.current = {
        f: frame.current?.getBoundingClientRect() ?? null,
        r: v.getBoundingClientRect(),
        at: now,
      };
    const { f, r } = rects.current;
    if (!wide && f && r.width && r.height)
      box = frameInPicture(pic, r, {
        x: f.left - r.left,
        y: f.top - r.top,
        w: f.width,
        h: f.height,
      });
    // Decided 2026-12-19: read the frame sharp (up to 960 px, the whole picture up to 1280 px), so
    // each thin bar keeps several pixels; shrinking it to 640 px blurred the bars into each other.
    const k = fitScale(box, wide ? 1280 : 960);
    const c = (canvas.current ??= document.createElement('canvas'));
    const w = Math.round(box.w * k);
    const h = Math.round(box.h * k);
    // Setting the size clears and reallocates the canvas; only do it when it changes.
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(v, box.x, box.y, box.w, box.h, 0, 0, c.width, c.height);
    return c;
  }, []);

  /**
   * A copy of the scan frame only (not the shopper or the room), at most PHOTO_MAX_PX on its
   * longer side. Kept as pixels; made into a JPEG only when a report is sent.
   */
  const keepFrame = useCallback((v: HTMLVideoElement): ScanMeta['photo'] => {
    const pic = { width: v.videoWidth, height: v.videoHeight };
    const f = rects.current?.f;
    const r = rects.current?.r;
    if (!pic.width || !pic.height || !f || !r?.width || !r.height) return undefined;
    const box = frameInPicture(
      pic,
      r,
      { x: f.left - r.left, y: f.top - r.top, w: f.width, h: f.height },
      0.05,
    );
    const k = fitScale(box, PHOTO_MAX_PX);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(box.w * k));
    c.height = Math.max(1, Math.round(box.h * k));
    const ctx = c.getContext('2d');
    if (!ctx) return undefined;
    try {
      ctx.drawImage(v, box.x, box.y, box.w, box.h, 0, 0, c.width, c.height);
    } catch {
      return undefined;
    }
    return () =>
      new Promise<Blob | null>((done) => {
        try {
          c.toBlob((b) => done(b), 'image/jpeg', PHOTO_QUALITY);
        } catch {
          done(null);
        }
      });
  }, []);

  const start = useCallback(
    async (fromTap = false) => {
      const id = ++run.current;
      wanted.current = true;
      if (fromTap) wakeSound();
      setState('starting');
      setDetail(null);
      const before = await cameraPermission();
      let read: Reader;
      try {
        const [s, r] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
              facingMode: { ideal: 'environment' },
              // Decided 2026-12-19: Full HD where the phone gives it, for sharper bars.
              width: { ideal: 1920 },
              height: { ideal: 1080 },
              frameRate: { ideal: 30 },
            },
          }),
          loadReader(),
        ]);
        if (id !== run.current) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream.current = s;
        read = r;
        const v = video.current;
        if (!v) return;
        v.srcObject = s;
        await v.play().catch(() => undefined);
        const track = s.getVideoTracks()[0];
        const caps = (track?.getCapabilities?.() ?? {}) as {
          torch?: boolean;
          focusMode?: string[];
        };
        // Keep focusing on what is in front of the camera (Android); iPhone does this itself.
        if (caps.focusMode?.includes('continuous'))
          await track
            ?.applyConstraints({
              advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
            })
            .catch(() => undefined);
        setTorch(caps.torch ? false : null);
        if (!caps.torch && track)
          void hasLight(track).then((yes) => {
            if (yes && id === run.current) setTorch(false);
          });
        setState('on');
        remember(OK_KEY);
        // Safari asks again on each visit unless the site is set to Allow; say how, once.
        if (before !== 'granted' && isIos() && !remembered(TIP_KEY)) setTip(true);
      } catch (e) {
        if (id !== run.current) return;
        stop();
        const err = e as { name?: string; message?: string };
        setDetail([err.name, err.message].filter(Boolean).join(': ') || null);
        setState(
          err.name === 'NotAllowedError' || err.name === 'SecurityError'
            ? 'denied'
            : err.name === 'NotFoundError' || err.name === 'OverconstrainedError'
              ? 'none'
              : 'error',
        );
        return;
      }
      // Read the newest camera frame, one read at a time, at most READ_EVERY_MS apart, so the
      // phone has time left for the rest of the screen.
      let n = 0;
      let started = 0;
      const nextFrame = (v: HTMLVideoElement) =>
        new Promise<void>((done) => {
          const rvfc = (v as unknown as { requestVideoFrameCallback?: (cb: () => void) => number })
            .requestVideoFrameCallback;
          if (rvfc) rvfc.call(v, () => done());
          else setTimeout(done, 33);
        });
      while (id === run.current) {
        const v = video.current;
        if (!v) break;
        const gap = READ_EVERY_MS - (performance.now() - started);
        if (gap > 0) await new Promise((r) => setTimeout(r, gap));
        if (id !== run.current) break;
        if (performance.now() < holdUntil.current) {
          await nextFrame(v);
          continue;
        }
        if (v.readyState >= 2) {
          started = performance.now();
          const wide = n % WIDE_EVERY === WIDE_EVERY - 1;
          n += 1;
          const c = grab(v, wide);
          const got = c ? await read(c, wide) : null;
          const code = got?.text ?? null;
          const now = Date.now();
          // Decided 2026-12-19 (owner: a blurry pack read as 9150491941670, which passes the
          // check digit): every code needs two matching reads, as in the store app's scanner.
          const sure = code !== null && confirmed(seen.current, code, now);
          seen.current = code ? { code, at: now } : seen.current;
          if (stale(doubt.current, now)) {
            doubt.current = null;
            setDoubting(false);
          }
          let take = true;
          if (code && sure && id === run.current && !isRepeat(last.current, code, now)) {
            const verdict = weigh(doubt.current, code, knownRef.current?.(code), now);
            doubt.current = verdict.doubt;
            setDoubting(verdict.doubt !== null);
            take = verdict.take;
          }
          if (code && sure && take && id === run.current && !isRepeat(last.current, code, now)) {
            last.current = { code, at: now };
            scanned();
            setHit(code);
            report.current(code, {
              source: 'camera',
              format: got?.format ?? null,
              photo: keepFrame(v),
            });
            if (!continuous) {
              stop();
              return;
            }
            // Like a shop scanner: a short pause, then the next item is read by itself.
            holdUntil.current = performance.now() + COOLDOWN_MS;
            setFlash(true);
            if (flashTimer.current) clearTimeout(flashTimer.current);
            flashTimer.current = setTimeout(() => setFlash(false), COOLDOWN_MS);
          } else if (code && sure && take) last.current = { code, at: now }; // still in front
        }
        await nextFrame(v);
      }
    },
    [continuous, grab, keepFrame, stop],
  );

  // Start by itself only when the camera is already allowed: no question pops up unasked.
  useEffect(() => {
    let live = true;
    const unwake = wakeSoundOnNextTap();
    void (async () => {
      if (autoStart === 'now') return void start(true);
      const p = await cameraPermission();
      if (live && (p === 'granted' || (p === 'unknown' && remembered(OK_KEY)))) void start();
    })();
    return () => {
      live = false;
      unwake();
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

  const blocked = state === 'denied' || state === 'none' || state === 'error';
  useEffect(() => onBlocked?.(blocked), [onBlocked, blocked]);

  const idle = state === 'idle' || state === 'denied' || state === 'none' || state === 'error';
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className={`cam${flash ? ' cam-hit' : ''}`} data-testid="camera" data-state={state}>
        <video ref={video} muted playsInline autoPlay hidden={idle} />
        {idle ? (
          <button type="button" className="cam-start" onClick={() => void start(true)}>
            <Icon name="camera" size={34} />
            <b>{state === 'idle' ? t('Tap to scan') : t('Try the camera again')}</b>
            <span className="small">
              {state === 'idle'
                ? t('Point the camera at a barcode. It reads it by itself.')
                : state === 'none'
                  ? t('No camera was found on this device.')
                  : state === 'error'
                    ? t('The camera could not start. Close other apps using it and try again.')
                    : t('The camera is blocked for this app.')}
            </span>
          </button>
        ) : (
          <>
            <div className="cam-frame" ref={frame} aria-hidden>
              <span className="cam-line" />
            </div>
            <span className="cam-caption" role="status" data-testid="cam-caption">
              {state === 'starting'
                ? t('Starting the camera…')
                : doubting
                  ? t('Hold still, reading again…')
                  : hit && (flash || !continuous)
                    ? `✓ ${hit}`
                    : hit
                      ? `✓ ${hit} · ${t('Point at the next barcode')}`
                      : t('Point at a barcode')}
            </span>
            <span className="cam-tools">
              {torch !== null ? (
                <button
                  type="button"
                  className="cam-btn"
                  aria-pressed={torch}
                  onClick={async () => {
                    const t = stream.current?.getVideoTracks()[0];
                    if (!t) return;
                    await t
                      .applyConstraints({
                        advanced: [{ torch: !torch } as MediaTrackConstraintSet],
                      })
                      .catch(() => undefined);
                    setTorch(!torch);
                  }}
                >
                  {torch ? t('Light off') : t('Light')}
                </button>
              ) : null}
              <button
                type="button"
                className="cam-btn"
                aria-pressed={sound}
                aria-label={sound ? t('Turn the beep off') : t('Turn the beep on')}
                data-testid="scan-sound"
                onClick={() => {
                  setSoundOn(!sound);
                  setSound(!sound);
                }}
              >
                {sound ? '🔊' : '🔇'}
              </button>
            </span>
          </>
        )}
        {onClose ? (
          <button
            type="button"
            className="cam-btn cam-close"
            aria-label={t('Close the camera')}
            onClick={onClose}
          >
            ✕
          </button>
        ) : null}
      </div>
      {/* Decided 2026-12-12 (owner): no Rescan button; the Scan tab keeps reading by itself. */}
      {state === 'denied' ? <AllowCamera detail={detail} /> : null}
      {state === 'error' && detail ? (
        <span className="muted small">{t('Phone says: {detail}', { detail })}</span>
      ) : null}
      {tip ? (
        <div className="notice small row between" style={{ alignItems: 'flex-start' }}>
          <span>
            {t('So Safari stops asking each visit: tap')} <b>{t('aA')}</b>{' '}
            {t('in the address bar →')} <b>{t('Website Settings')}</b> → <b>{t('Camera')}</b> →{' '}
            <b>{t('Allow')}</b>.
          </span>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              remember(TIP_KEY);
              setTip(false);
            }}
          >
            {t('Got it')}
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
  compact = false,
  label,
  known,
  below,
}: {
  /**
   * Owner, 2027-01-01: stands right under the camera, where "Type a barcode instead" was. The
   * field for a typed barcode then shows by itself when the camera cannot be used.
   */
  below?: ReactNode;
  /** Decided 2026-12-19: whether the store has a code; see Camera. */
  known?: (code: string) => boolean | undefined;
  /** `meta`: how the code was read (camera, typed, the phone app), for reports to the store. */
  onCode: (code: string, meta: ScanMeta) => void;
  live?: boolean;
  /** With `compact`: a big camera button with this text (the welcome's "Scan the QR poster"). */
  label?: string;
  /** Decided 2026-12-08: only the camera button (a search box beside it takes typed codes). */
  compact?: boolean;
}) {
  const [sheet, setSheet] = useState(false);
  const [typed, setTyped] = useState('');
  const [native, setNative] = useState(false);
  const [camera, setCamera] = useState(false);
  const [typing, setTyping] = useState(false);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    setNative(Boolean(window.HaydarNative?.scanner && window.ReactNativeWebView));
    setCamera(canUseCamera());
  }, []);

  // The phone app hands back the code it read as an event (apps/market-mobile/src/bridge.ts).
  useEffect(() => {
    if (!native) return;
    const got = (e: Event) => {
      const code = (e as CustomEvent<unknown>).detail;
      if (typeof code === 'string') onCode(code, { source: 'app', format: null });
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
    if (typed.trim()) onCode(typed.trim(), TYPED);
    setTyped('');
  };
  const showButton = native || (camera && !live);
  const sheetView = sheet ? (
    <div className="cam-sheet" role="dialog" aria-modal="true" aria-label={t('Scan a barcode')}>
      <Camera
        onCode={(c, meta) => {
          setSheet(false);
          onCode(c, meta);
        }}
        continuous={false}
        autoStart="now"
        onClose={() => setSheet(false)}
      />
    </div>
  ) : null;

  if (compact)
    return showButton ? (
      <>
        {label ? (
          <button
            type="button"
            className="cam-start-big"
            onClick={openCamera}
            data-testid="scan-camera"
          >
            <Icon name="camera" size={28} /> {label}
          </button>
        ) : (
          <button
            type="button"
            className="icon-btn cam-open"
            aria-label={t('Scan with the camera')}
            onClick={openCamera}
            data-testid="scan-camera"
          >
            <Icon name="camera" size={22} />
          </button>
        )}
        {sheetView}
      </>
    ) : null;

  return (
    <div className="stack">
      {live && camera && !native ? (
        <Camera
          onCode={onCode}
          continuous
          autoStart="allowed"
          known={known}
          onBlocked={setBlocked}
        />
      ) : null}
      {live && native ? (
        <button type="button" className="cam-start-big" onClick={openCamera}>
          <Icon name="camera" size={30} /> {t('Scan with the camera')}
        </button>
      ) : null}
      {/* Decided 2026-12-10 (owner): on Scan the typed barcode is one tap away, to leave room. */}
      {below}
      {live && camera && !native && !typing && !below ? (
        <button
          type="button"
          className="link small type-code"
          onClick={() => setTyping(true)}
          data-testid="type-code"
        >
          {t('Type a barcode instead')}
        </button>
      ) : null}
      {/* Not a form: the scanner sits inside other forms. Enter (or a USB scanner) finds the code. */}
      {live && camera && !native && !(below ? blocked : typing) ? null : (
        <div className="row">
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              find();
            }}
            placeholder={live && camera ? t('Or type a barcode') : t('Scan or type a barcode')}
            inputMode="numeric"
            enterKeyHint="search"
            aria-label={t('Barcode')}
            style={{ flex: 1, minWidth: 0 }}
          />
          <button type="button" className="ghost" onClick={find}>
            {t('Find')}
          </button>
          {showButton ? (
            <button
              type="button"
              className="icon-btn cam-open"
              aria-label={t('Scan with the camera')}
              onClick={openCamera}
              data-testid="scan-camera"
            >
              <Icon name="camera" size={22} />
            </button>
          ) : null}
        </div>
      )}
      {sheetView}
    </div>
  );
}
