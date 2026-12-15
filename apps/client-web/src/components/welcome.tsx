'use client';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { patch } from '../lib/api';
import { BASE_PATH } from '../lib/base';
import { LanguagePicker, t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { useAction } from '../lib/use-load';
import { Icon } from './icons';
import { Scanner } from './scanner';
import { TelegramPrompt } from './telegram';

/** The store and token in a join link or QR poster (full address, path, or with /client). */
export function joinTarget(text: string): { storeId: string; token: string } | null {
  const m = /\/join\/([0-9a-fA-F-]{36})\/([A-Za-z0-9_-]+)/.exec(text.trim());
  return m ? { storeId: m[1]!, token: m[2]! } : null;
}

/**
 * Decided 2026-12-10 (owner): a client who has not joined a store yet gets a welcome, not an empty
 * list. Value first (what the app does, in three steps), a goal gradient (setup progress, with the
 * steps already done ticked), make it yours (name and language, saved here), and the one thing
 * left: join a store by scanning its QR poster or pasting its link.
 */
export function Welcome() {
  const { me, reloadMe, setLanguage } = useSession();
  const router = useRouter();
  const [name, setName] = useState(me?.name ?? '');
  const [link, setLink] = useState('');
  const [bad, setBad] = useState(false);
  const [named, setNamed] = useState(false);
  const act = useAction();

  const open = (text: string, fromQr: boolean) => {
    const to = joinTarget(text);
    if (!to) {
      setBad(true);
      return;
    }
    setBad(false);
    router.push(`/join/${to.storeId}/${to.token}${fromQr ? '?src=qr' : ''}`);
  };

  async function saveName(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || name.trim() === me?.name) return;
    const ok = await act.run(async () => {
      await patch('/client/me', { name: name.trim() });
      await reloadMe();
      return true;
    });
    if (ok) setNamed(true);
  }

  if (!me) return null;
  const first = me.name.split(/\s+/)[0] ?? me.name;
  const steps = [
    { done: true, label: t('Account created') },
    { done: true, label: t('Mobile number added') },
    { done: false, label: t('Join your first store') },
  ];
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <div className="stack welcome" data-testid="welcome">
      <header className="welcome-hero">
        <img
          className="welcome-mark"
          src={`${BASE_PATH}/haypay-icon.svg`}
          alt={t('HayPay')}
          width={56}
          height={56}
        />
        <div>
          <h1>{t('Welcome, {name}!', { name: first })}</h1>
          <p className="muted">
            {t('Shop without the queue: scan, pay on your phone and walk out.')}
          </p>
        </div>
      </header>

      <section className="card stack" aria-label={t('Getting started')}>
        <div className="row between">
          <b>{t('Getting started')}</b>
          <span className="muted small">
            {t('{done} of {all} done', { done: doneCount, all: steps.length })}
          </span>
        </div>
        <div
          className="welcome-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuenow={doneCount}
        >
          <span style={{ width: `${(doneCount / steps.length) * 100}%` }} />
        </div>
        <ol className="welcome-steps">
          {steps.map((s) => (
            <li key={s.label} className={s.done ? 'done' : ''}>
              <span className="welcome-tick" aria-hidden>
                {s.done ? '✓' : ''}
              </span>
              {s.label}
            </li>
          ))}
        </ol>
      </section>

      <section className="card stack" data-testid="welcome-join">
        <h2 style={{ margin: 0 }}>{t('Join your first store')}</h2>
        <span className="muted small">
          {t('Stores that use Haydar have a QR poster at the door, or send you a link.')}
        </span>
        <Scanner compact label={t('Scan the store’s QR poster')} onCode={(c) => open(c, true)} />
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            open(link, false);
          }}
        >
          <input
            className="grow"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder={t('Or paste the store’s link')}
            aria-label={t('Store link')}
            data-testid="welcome-link"
          />
          <button disabled={!link.trim()}>{t('Open')}</button>
        </form>
        {bad ? (
          <div className="notice error">
            {t('That is not a store link. Scan the QR poster, or ask the store for its link.')}
          </div>
        ) : null}
      </section>

      <TelegramPrompt />

      <section className="card stack">
        <h2 style={{ margin: 0 }}>{t('Make it yours')}</h2>
        <form className="row" onSubmit={saveName}>
          <label className="grow">
            {t('Your name, as stores see it')}
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </label>
          <button disabled={act.busy || !name.trim() || name.trim() === me.name}>
            {t('Save')}
          </button>
        </form>
        {named ? <span className="muted small">{t('Saved.')}</span> : null}
        {act.error ? <div className="notice error">{act.error}</div> : null}
        <div className="row between">
          <span>{t('Language')}</span>
          <LanguagePicker onChange={setLanguage} />
        </div>
      </section>

      <section className="card stack">
        <h2 style={{ margin: 0 }}>{t('How it works')}</h2>
        <ol className="welcome-how">
          <li>
            <Icon name="scan" /> {t('Scan each item as you pick it up.')}
          </li>
          <li>
            <Icon name="tag" /> {t('Pay by bank transfer or a coupon, right on your phone.')}
          </li>
          <li>
            <Icon name="receipt" /> {t('Show your pass at the door and go.')}
          </li>
        </ol>
      </section>
    </div>
  );
}
