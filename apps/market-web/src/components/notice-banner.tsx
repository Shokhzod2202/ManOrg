'use client';
import { useRouter } from 'next/navigation';
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { get, post } from '../lib/api';
import { intl } from '../lib/i18n';
import { openOtherApp } from '../lib/handoff';
import { NOTICE_EVENT, type Notice, pageOf, textOf } from '../lib/notices';
import { useSession } from '../lib/session';

/** How often unread notices are checked while the app is open and on screen. */
const POLL_MS = 20_000;
/** How long a banner stays before it goes up by itself. */
const SHOW_MS = 6_000;
/** Dragged up this far (px), it closes. */
const CLOSE_AT = 40;

/**
 * Decided 2026-12-11 (owner): a notice that comes while the app is open drops down from the top
 * like a phone's push notification, stays a few seconds (paused while touched), then goes back
 * up. Drag it up to close it; tap it to open what it is about. Notices already there when the app
 * opens are not shown again (the bell has them).
 */
export function NoticeBanner() {
  const { me, orgs, org, chooseOrg } = useSession();
  const router = useRouter();
  const seen = useRef<Set<string> | null>(null);
  const [queue, setQueue] = useState<Notice[]>([]);
  const [leaving, setLeaving] = useState(false);
  const [dy, setDy] = useState(0);
  const drag = useRef<{ y: number; t: number; moved: boolean } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const now = queue[0] ?? null;

  // Poll for new unread notices.
  useEffect(() => {
    if (!me) return;
    let live = true;
    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      const r = await get<{ items: Notice[] }>('/notifications?unread=true', { org: null }).catch(
        () => null,
      );
      if (!r || !live) return;
      if (!seen.current) {
        seen.current = new Set(r.items.map((n) => n.id));
        return;
      }
      const fresh = r.items.filter((n) => !seen.current!.has(n.id)).reverse();
      if (!fresh.length) return;
      for (const n of fresh) seen.current.add(n.id);
      // At most three wait their turn; older ones are on the bell.
      setQueue((q) => [...q, ...fresh].slice(-3));
      window.dispatchEvent(new Event(NOTICE_EVENT));
    };
    void check();
    const id = window.setInterval(() => void check(), POLL_MS);
    const onShow = () => void check();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      live = false;
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [me]);

  const close = useCallback(() => {
    window.clearTimeout(timer.current);
    setLeaving(true);
    window.setTimeout(() => {
      setQueue((q) => q.slice(1));
      setLeaving(false);
      setDy(0);
    }, 320);
  }, []);

  // Each banner goes up by itself after a while, unless it is being touched.
  const arm = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(close, SHOW_MS);
  }, [close]);
  useEffect(() => {
    if (!now) return;
    arm();
    return () => window.clearTimeout(timer.current);
  }, [now, arm]);

  if (!now) return null;
  const m = orgs.find((x) => x.organization.id === now.organizationId) ?? null;
  const text = textOf(now, Boolean(m));

  async function open(n: Notice) {
    close();
    await post(`/notifications/${n.id}/read`, undefined, { org: null }).catch(() => undefined);
    window.dispatchEvent(new Event(NOTICE_EVENT));
    const bakeryOrg = m?.organization.type === 'provider';
    const href = pageOf(n, bakeryOrg, m?.organization.type === 'distributor', Boolean(m));
    if (bakeryOrg) {
      void openOtherApp(href);
      return;
    }
    if (m && m.organization.id !== org?.organization.id) chooseOrg(m.organization.id);
    router.push(href);
  }

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    drag.current = { y: e.clientY, t: performance.now(), moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
    window.clearTimeout(timer.current);
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const d = e.clientY - drag.current.y;
    if (Math.abs(d) > 4) drag.current.moved = true;
    // Up follows the finger; down only gives a little.
    setDy(d < 0 ? d : d * 0.2);
  };
  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = drag.current;
    drag.current = null;
    if (!g) return;
    const d = e.clientY - g.y;
    const speed = d / Math.max(1, performance.now() - g.t);
    if (d < -CLOSE_AT || speed < -0.5) {
      close();
      return;
    }
    setDy(0);
    if (!g.moved) void open(now);
    else arm();
  };

  const when = new Intl.RelativeTimeFormat(intl(), { numeric: 'auto' }).format(0, 'second');
  return (
    <div className="nb-wrap" aria-live="polite">
      <div
        key={now.id}
        className={`nb${leaving ? ' out' : ''}${dy ? ' dragging' : ''}`}
        style={
          dy
            ? { transform: `translateY(${dy}px)`, opacity: Math.max(0.3, 1 + dy / 160) }
            : undefined
        }
        role="button"
        tabIndex={0}
        aria-label={text}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          drag.current = null;
          setDy(0);
          arm();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void open(now);
          if (e.key === 'Escape') close();
        }}
        data-testid="notice-banner"
      >
        <img src="/logo.png" alt="" className="nb-logo" />
        <div className="nb-body">
          <div className="nb-top">
            <b>{m?.organization.name ?? 'HAYDAR'}</b>
            <span>{when}</span>
          </div>
          <div className="nb-text">{text}</div>
        </div>
        <span className="nb-grip" aria-hidden="true" />
        {!leaving && !dy ? (
          <span className="nb-timer" style={{ animationDuration: `${SHOW_MS}ms` }} />
        ) : null}
      </div>
    </div>
  );
}
