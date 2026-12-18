'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SiteBrand } from './top-bar';
import { ErrorNote } from './ui';
import { ApiError, get, put } from '../lib/api';
import { LanguagePicker, t } from '../lib/i18n';
import {
  autostartFile,
  autostartOffFile,
  isNatural,
  pickVoice,
  SAMPLE,
  SOFT,
  SPEAKER_LOCALES,
  type SpeakerLocale,
  thankYou,
} from '../lib/speaker';
import { useAction } from '../lib/use-load';

interface Notice {
  text: string;
  locale: SpeakerLocale;
}
interface Notices {
  notices: Notice[];
  noticeMinutes: number;
  version: number;
}
interface Page extends Notices {
  store: string;
  now: string;
}
interface Transfer {
  id: string;
  firstName: string;
  locale: SpeakerLocale;
  amount: number;
  at: string;
}
type Say =
  | { kind: 'thanks'; id: string; firstName: string; amount: number; locale: SpeakerLocale }
  | { kind: 'notice'; text: string; locale: SpeakerLocale }
  | { kind: 'test'; locale: SpeakerLocale };

const POLL_MS = 4000;
const SAID_KEY = 'haydar.speaker.said';
const LANG_NAME: Record<SpeakerLocale, string> = {
  en: 'English',
  ko: '한국어',
  uz: "O'zbekcha",
  ru: 'Русский',
};

/** Ids already thanked in the last hour, kept across reloads (per browser; may be empty). */
function loadSaid(): Map<string, number> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(SAID_KEY) ?? '[]') as [string, number][];
    const hour = Date.now() - 3_600_000;
    return new Map(raw.filter(([, at]) => at > hour));
  } catch {
    return new Map();
  }
}
function storeSaid(said: Map<string, number>) {
  try {
    window.localStorage.setItem(SAID_KEY, JSON.stringify([...said].slice(-200)));
  } catch {
    // private window: the server's time window still keeps repeats rare
  }
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Decided 2026-12-18 (owner): the transfer speaker page, opened from the link made in Handheld
 * checkout → Set up, with no sign-in, on a computer in the store. It thanks each customer aloud
 * in their own app language when their bank transfer is received, reads the store's notices in
 * between, and can set itself to open when the computer starts (Windows, Microsoft Edge).
 */
export function TransferSpeaker({ token }: { token: string }) {
  const base = `/public/speaker/${encodeURIComponent(token)}`;
  const [page, setPage] = useState<Page | null>(null);
  const [missing, setMissing] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [blocked, setBlocked] = useState(false);
  const [on, setOn] = useState(true);
  const [online, setOnline] = useState(true);
  const [log, setLog] = useState<{ text: string; at: number }[]>([]);
  const [draft, setDraft] = useState<Notices | null>(null);
  const [saved, setSaved] = useState(false);
  const load = useAction();
  const save = useAction();

  const queue = useRef<Say[]>([]);
  const speaking = useRef(false);
  const cursor = useRef<string | undefined>(undefined);
  const said = useRef<Map<string, number>>(new Map());
  const noticeAt = useRef(Date.now());
  const noticeNext = useRef(0);
  const pageRef = useRef<Page | null>(null);
  const onRef = useRef(on);
  onRef.current = on;
  pageRef.current = page;

  // The browser's voices arrive a moment after load (and again when Edge adds its online ones).
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const read = () => setVoices(window.speechSynthesis.getVoices());
    read();
    window.speechSynthesis.addEventListener('voiceschanged', read);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', read);
  }, []);
  // Find out at once whether the browser lets the page speak before a tap (it does when the
  // start file opened it): a silent, empty test.
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const probe = new SpeechSynthesisUtterance(' ');
    probe.volume = 0;
    probe.onerror = (e) => {
      if (e.error === 'not-allowed') setBlocked(true);
    };
    window.speechSynthesis.speak(probe);
  }, []);
  const voicesRef = useRef(voices);
  voicesRef.current = voices;

  const next = useCallback(() => {
    if (speaking.current || !onRef.current) return;
    const item = queue.current.shift();
    if (!item || !('speechSynthesis' in window)) return;
    let locale = item.locale;
    let voice = pickVoice(voicesRef.current, locale);
    // Never read a language with another language's voice (no broken Uzbek).
    if (!voice && item.kind === 'notice') return next();
    if (!voice) {
      locale = 'en';
      voice = pickVoice(voicesRef.current, 'en');
    }
    const text =
      item.kind === 'thanks'
        ? thankYou(locale, item.firstName, item.amount)
        : item.kind === 'test'
          ? SAMPLE[locale]
          : item.text;
    const u = new SpeechSynthesisUtterance(text);
    if (voice) u.voice = voice;
    u.lang = voice?.lang ?? locale;
    u.rate = SOFT.rate;
    u.pitch = SOFT.pitch;
    u.volume = SOFT.volume;
    speaking.current = true;
    const done = () => {
      speaking.current = false;
      setTimeout(next, 600);
    };
    u.onstart = () => setBlocked(false);
    u.onend = done;
    u.onerror = (e) => {
      // Chrome and Edge refuse to speak before the first tap unless opened by the start file.
      if (e.error === 'not-allowed') {
        setBlocked(true);
        queue.current.unshift(item);
        speaking.current = false;
        return;
      }
      done();
    };
    if (item.kind !== 'test') setLog((l) => [{ text, at: Date.now() }, ...l].slice(0, 8));
    window.speechSynthesis.speak(u);
  }, []);

  const say = useCallback(
    (item: Say, first = false) => {
      if (first) queue.current.unshift(item);
      else queue.current.push(item);
      next();
    },
    [next],
  );

  // Open the page: store name and notices, and the server's clock.
  useEffect(() => {
    said.current = loadSaid();
    void load.run(async () => {
      try {
        const p = await get<Page>(base);
        setPage(p);
        setDraft({ notices: p.notices, noticeMinutes: p.noticeMinutes, version: p.version });
        cursor.current = new Date(Date.parse(p.now) - 60_000).toISOString();
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) setMissing(true);
        else throw e;
      }
    });
    // Load once per link.
  }, [base]);

  // Ask for new transfers every few seconds; say each one once.
  useEffect(() => {
    if (!page || missing) return;
    let stop = false;
    const tick = async () => {
      try {
        const q = cursor.current ? `?after=${encodeURIComponent(cursor.current)}` : '';
        const r = await get<Notices & { transfers: Transfer[]; now: string }>(
          `${base}/transfers${q}`,
        );
        setOnline(true);
        cursor.current = r.now;
        for (const tr of r.transfers) {
          if (said.current.has(tr.id)) continue;
          said.current.set(tr.id, Date.now());
          say({ kind: 'thanks', ...tr }, true);
        }
        storeSaid(said.current);
        const cur = pageRef.current;
        if (cur && r.version !== cur.version)
          setPage({
            ...cur,
            notices: r.notices,
            noticeMinutes: r.noticeMinutes,
            version: r.version,
          });
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) setMissing(true);
        else setOnline(false);
      }
      if (!stop) timer = setTimeout(tick, POLL_MS);
    };
    let timer = setTimeout(tick, 300);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [page !== null, missing, base, say]);

  // Notices: one every noticeMinutes, in turn, only while nothing else is being said.
  useEffect(() => {
    const id = setInterval(() => {
      const p = pageRef.current;
      if (!p || !p.notices.length || !onRef.current) return;
      if (Date.now() - noticeAt.current < p.noticeMinutes * 60_000) return;
      if (speaking.current || queue.current.length) return;
      noticeAt.current = Date.now();
      const n = p.notices[noticeNext.current % p.notices.length]!;
      noticeNext.current += 1;
      say({ kind: 'notice', text: n.text, locale: n.locale });
    }, 10_000);
    return () => clearInterval(id);
  }, [say]);

  const start = () => {
    setBlocked(false);
    setOn(true);
    onRef.current = true;
    window.speechSynthesis?.cancel();
    speaking.current = false;
    next();
  };

  const saveNotices = async () => {
    if (!draft) return;
    const r = await save.run(() =>
      put<Notices>(`${base}/notices`, {
        notices: draft.notices.map((n) => ({ text: n.text.trim(), locale: n.locale })),
        noticeMinutes: draft.noticeMinutes,
        version: page?.version ?? draft.version,
      }),
    );
    if (r && page) {
      setPage({ ...page, ...r });
      setDraft(r);
      noticeAt.current = Date.now();
      setSaved(true);
      setTimeout(() => setSaved(false), 1600);
    }
  };

  if (missing)
    return (
      <div className="auth">
        <div className="card form" data-testid="speaker-missing">
          <SiteBrand />
          <h2>{t('This speaker link does not work')}</h2>
          <p className="muted">
            {t('It was turned off or replaced. Open Handheld checkout → Set up for the new link.')}
          </p>
        </div>
      </div>
    );
  if (!page || !draft)
    return (
      <div className="public-catalog">
        {load.error ? (
          <ErrorNote error={load.error} />
        ) : (
          <div className="empty">{t('Loading…')}</div>
        )}
      </div>
    );

  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const uzVoice = pickVoice(voices, 'uz');
  const pageUrl = typeof window !== 'undefined' ? window.location.href.split(/[?#]/)[0]! : '';
  const bad = draft.notices.some((n) => !n.text.trim() || n.text.length > 300);
  const setNotice = (i: number, n: Partial<Notice>) =>
    setDraft({ ...draft, notices: draft.notices.map((x, j) => (j === i ? { ...x, ...n } : x)) });

  return (
    <div className="public-catalog speaker stack" data-testid="transfer-speaker">
      <div className="row between">
        <SiteBrand />
        <LanguagePicker />
      </div>

      <header className="card stack speaker-head">
        <span className="muted small">{t('Transfer speaker')}</span>
        <h1 style={{ margin: 0 }}>{page.store}</h1>
        <div className="row wrap" style={{ gap: 10, alignItems: 'center' }}>
          <span
            className={`speaker-dot${on && online && !blocked ? ' live' : ''}`}
            aria-hidden="true"
          />
          <b data-testid="speaker-status">
            {!supported
              ? t('This browser cannot speak. Open the link in Microsoft Edge.')
              : !online
                ? t('No connection. Trying again…')
                : blocked
                  ? t('Tap Start to turn the voice on.')
                  : on
                    ? t('Listening for bank transfers')
                    : t('Voice is paused')}
          </b>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          {blocked || !on ? (
            <button
              type="button"
              className="speaker-start"
              data-testid="speaker-start"
              onClick={start}
            >
              {t('Start')}
            </button>
          ) : (
            <button
              type="button"
              className="ghost"
              data-testid="speaker-pause"
              onClick={() => {
                setOn(false);
                window.speechSynthesis?.cancel();
                speaking.current = false;
              }}
            >
              {t('Pause voice')}
            </button>
          )}
        </div>
        <span className="muted small">
          {t(
            'Each customer hears: “Thank you, {name}, for your {amount} won payment. Your transfer is received.” in the language of their app.',
            { name: 'Aziz', amount: '12000' },
          )}
        </span>
      </header>

      {log.length ? (
        <section className="card stack" data-testid="speaker-log">
          <b>{t('Just said')}</b>
          {log.map((l) => (
            <span key={`${l.at}-${l.text}`} className="small">
              {new Date(l.at).toLocaleTimeString()} · {l.text}
            </span>
          ))}
        </section>
      ) : null}

      <section className="card stack" data-testid="speaker-voices">
        <b>{t('Voices')}</b>
        {SPEAKER_LOCALES.map((l) => {
          const v = pickVoice(voices, l);
          return (
            <div key={l} className="row between wrap" style={{ gap: 8 }}>
              <span>
                <b>{LANG_NAME[l]}</b>{' '}
                <span className={`small ${v && isNatural(v) ? 'muted' : 'speaker-warn'}`}>
                  {v
                    ? `${v.name}${isNatural(v) ? '' : ` · ${t('not a natural voice')}`}`
                    : t('No voice in this browser')}
                </span>
              </span>
              <button
                type="button"
                className="ghost"
                disabled={!v}
                onClick={() => say({ kind: 'test', locale: l }, true)}
              >
                {t('Test')}
              </button>
            </div>
          );
        })}
        {!uzVoice ? (
          <div className="notice error" data-testid="speaker-uz-missing">
            {t(
              'This browser has no Uzbek voice. Open this link in Microsoft Edge (Windows) for the native Uzbek voice Madina. Until then Uzbek customers are thanked in English.',
            )}
          </div>
        ) : null}
      </section>

      <section className="card stack" data-testid="speaker-notices">
        <b>{t('Notices')}</b>
        <span className="muted small">
          {t(
            'Read aloud in the same soft voice, one at a time, when no transfer is being announced.',
          )}
        </span>
        {draft.notices.map((n, i) => (
          <div key={i} className="stack" style={{ gap: 6 }}>
            <textarea
              rows={2}
              maxLength={300}
              value={n.text}
              placeholder={t('For example: Fresh bread every morning at 9.')}
              onChange={(e) => setNotice(i, { text: e.target.value })}
            />
            <div className="row wrap" style={{ gap: 8 }}>
              <select
                aria-label={t('Language')}
                value={n.locale}
                onChange={(e) => setNotice(i, { locale: e.target.value as SpeakerLocale })}
              >
                {SPEAKER_LOCALES.map((l) => (
                  <option key={l} value={l}>
                    {LANG_NAME[l]}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="ghost"
                disabled={!n.text.trim() || !pickVoice(voices, n.locale)}
                onClick={() => say({ kind: 'notice', text: n.text, locale: n.locale }, true)}
              >
                {t('Play')}
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() =>
                  setDraft({ ...draft, notices: draft.notices.filter((_, j) => j !== i) })
                }
              >
                {t('Remove')}
              </button>
            </div>
          </div>
        ))}
        {draft.notices.length < 10 ? (
          <button
            type="button"
            className="ghost"
            data-testid="speaker-add-notice"
            onClick={() =>
              setDraft({ ...draft, notices: [...draft.notices, { text: '', locale: 'ko' }] })
            }
          >
            {t('Add a notice')}
          </button>
        ) : null}
        <label className="stack" style={{ gap: 2 }}>
          <span className="field-label">{t('Minutes between notices')}</span>
          <input
            type="number"
            min={1}
            max={240}
            inputMode="numeric"
            style={{ width: 96 }}
            value={draft.noticeMinutes}
            onChange={(e) =>
              setDraft({
                ...draft,
                noticeMinutes: Math.min(240, Math.max(1, Math.round(Number(e.target.value) || 1))),
              })
            }
          />
        </label>
        <ErrorNote error={save.error} />
        {saved ? <div className="notice">{t('Saved.')}</div> : null}
        <button type="button" disabled={save.busy || bad} onClick={() => void saveNotices()}>
          {t('Save notices')}
        </button>
      </section>

      <section className="card stack" data-testid="speaker-autostart">
        <b>{t('Auto start')}</b>
        <span className="muted small">
          {t(
            'Opens this page by itself in Microsoft Edge every time this Windows computer starts, ready to speak without a tap.',
          )}
        </span>
        <ol className="small" style={{ margin: 0, paddingLeft: 20 }}>
          <li>{t('Tap Turn on auto start. A small file downloads.')}</li>
          <li>{t('Open the file once. If Windows asks, choose More info, then Run anyway.')}</li>
          <li>{t('Done. Close this window; the speaker opens again on its own.')}</li>
        </ol>
        <div className="row wrap" style={{ gap: 8 }}>
          <button
            type="button"
            data-testid="speaker-autostart-on"
            onClick={() => download('Haydar Speaker - auto start on.cmd', autostartFile(pageUrl))}
          >
            {t('Turn on auto start')}
          </button>
          <button
            type="button"
            className="ghost"
            data-testid="speaker-autostart-off"
            onClick={() => download('Haydar Speaker - auto start off.cmd', autostartOffFile())}
          >
            {t('Turn off auto start')}
          </button>
        </div>
        <span className="muted small">
          {t(
            'Keep the computer’s sound on. Anyone with this link can hear payments and change notices, so keep it inside the store.',
          )}
        </span>
      </section>
    </div>
  );
}
