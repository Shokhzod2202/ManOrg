'use client';

import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { t } from '../lib/i18n';
import { API_REFUSED, type ApiError } from '../lib/api';
import { dismiss, subscribe, type Toast, toast } from '../lib/toast';

/** Decided 2026-11-30: the big done / not saved messages (see lib/toast.ts). */
export function Toaster() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => subscribe(setItems), []);
  useEffect(() => {
    const onRefused = (ev: Event) => {
      const err = (ev as CustomEvent<ApiError>).detail;
      const reasons = err.fields ? [...new Set(Object.values(err.fields).flat())] : [];
      toast.error(
        t('Not saved'),
        reasons.length ? reasons.map((r) => t(r)).join(' ') : t(err.message),
      );
    };
    window.addEventListener(API_REFUSED, onRefused);
    return () => window.removeEventListener(API_REFUSED, onRefused);
  }, []);
  return (
    <div className="toasts" aria-live="polite">
      {items.map((x) => (
        <ToastItem key={x.id} x={x} />
      ))}
    </div>
  );
}

/** How far a message is dragged before letting go removes it. */
const FLICK_PX = 40;

/**
 * Decided 2026-12-04: a message can be pushed away before it goes by itself: drag it up or to
 * either side and let go (a tap also closes it). Dragged less than that, it springs back.
 */
function ToastItem({ x }: { x: Toast }) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const [drag, setDrag] = useState({ dx: 0, dy: 0 });
  const [gone, setGone] = useState<'up' | 'left' | 'right' | null>(null);

  function away(dir: 'up' | 'left' | 'right') {
    setGone(dir);
    setTimeout(() => dismiss(x.id), 180);
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (gone) return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const dy = e.clientY - s.y;
    // Down is not a way out: it only gives a little.
    setDrag({ dx: e.clientX - s.x, dy: dy > 0 ? dy / 4 : dy });
  }
  function up(e: PointerEvent<HTMLDivElement>) {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    start.current = null;
    const { dx, dy } = drag;
    if (Math.abs(dx) < 6 && Math.abs(dy) < 6) away('up');
    else if (-dy > FLICK_PX && -dy >= Math.abs(dx)) away('up');
    else if (Math.abs(dx) > FLICK_PX) away(dx < 0 ? 'left' : 'right');
    setDrag({ dx: 0, dy: 0 });
  }

  const moving = start.current !== null;
  const transform = gone
    ? gone === 'up'
      ? 'translateY(-140%)'
      : `translateX(${gone === 'left' ? '-' : ''}120%)`
    : drag.dx || drag.dy
      ? `translate(${drag.dx}px, ${drag.dy}px)`
      : undefined;
  return (
    <div
      className={`toast ${x.kind}`}
      role={x.kind === 'error' ? 'alert' : 'status'}
      data-testid="toast"
      style={{
        transform,
        opacity: gone ? 0 : 1 - Math.min(0.6, Math.max(Math.abs(drag.dx), -drag.dy) / 200),
        transition: moving ? 'none' : 'transform 0.18s ease-out, opacity 0.18s ease-out',
      }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => {
        start.current = null;
        setDrag({ dx: 0, dy: 0 });
      }}
    >
      <span className="toast-icon" aria-hidden>
        {x.kind === 'ok' ? '✓' : '!'}
      </span>
      <span className="toast-text">
        <b>{x.title}</b>
        {x.detail ? <span>{x.detail}</span> : null}
      </span>
    </div>
  );
}

/**
 * A save confirmation that used to be a small "Saved" label: shown as the big green message
 * whenever `msg` is set.
 */
export function Flash({ msg }: { msg: string | null | undefined }) {
  useEffect(() => {
    if (msg) toast.ok(t(msg));
  }, [msg]);
  return null;
}
