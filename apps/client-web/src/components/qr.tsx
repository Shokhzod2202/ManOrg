'use client';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

/** A QR code drawn as SVG on the phone (no picture leaves the device). */
export function Qr({ text, size = 240, label }: { text: string; size?: number; label: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    let live = true;
    void QRCode.toString(text, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }).then((s) => {
      if (live) setSvg(s);
    });
    return () => {
      live = false;
    };
  }, [text]);
  return (
    <div
      role="img"
      aria-label={label}
      className="qr"
      style={{ width: size, height: size, background: '#fff' }}
      // The SVG comes from the QR library for our own text, not from anyone's input as markup.
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
