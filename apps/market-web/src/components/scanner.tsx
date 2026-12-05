'use client';
import { useEffect, useRef, useState } from 'react';

interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
declare global {
  interface Window {
    BarcodeDetector?: new (opts?: { formats?: string[] }) => Detector;
    /** Set by the Haydar Store phone app (apps/market-mobile), which scans with the camera. */
    HaydarNative?: { scanner?: boolean };
    ReactNativeWebView?: { postMessage: (data: string) => void };
  }
}

/**
 * Camera barcode scanning in the browser where it supports BarcodeDetector (Chrome on Android and
 * desktop). Elsewhere the field still takes a typed code or a USB scanner. The phone app scans too.
 */
export function Scanner({ onCode }: { onCode: (code: string) => void }) {
  const [on, setOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const native =
    typeof window !== 'undefined' &&
    Boolean(window.HaydarNative?.scanner && window.ReactNativeWebView);
  const supported = native || (typeof window !== 'undefined' && Boolean(window.BarcodeDetector));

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
    if (!on || native || !window.BarcodeDetector) return;
    let stream: MediaStream | null = null;
    let stop = false;
    const detector = new window.BarcodeDetector({
      formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'qr_code'],
    });
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        while (!stop) {
          const hits = await detector.detect(video.current).catch(() => []);
          if (hits[0]?.rawValue) {
            onCode(hits[0].rawValue);
            setOn(false);
            break;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch {
        setError('The camera is not available. Type the code instead.');
        setOn(false);
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [on, native, onCode]);

  const [typed, setTyped] = useState('');
  const find = () => {
    if (typed.trim()) onCode(typed.trim());
    setTyped('');
  };
  return (
    <div className="stack">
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
          placeholder="Scan or type a barcode"
          style={{ flex: 1 }}
        />
        <button type="button" className="ghost" onClick={find}>
          Find
        </button>
        {supported ? (
          <button
            type="button"
            onClick={() => {
              if (native) window.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'scan' }));
              else setOn(!on);
            }}
          >
            {on ? 'Stop camera' : 'Scan with camera'}
          </button>
        ) : null}
      </div>
      {on ? (
        <video
          ref={video}
          muted
          playsInline
          style={{ width: '100%', maxWidth: 420, borderRadius: 12 }}
        />
      ) : null}
      {error ? <span className="field-error">{error}</span> : null}
    </div>
  );
}
