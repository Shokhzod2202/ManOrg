'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { DeleteAccount } from '../../../components/delete-account';
import { AuthButtons } from '../../../components/guest';
import { InstallCard } from '../../../components/install';
import { TelegramCard } from '../../../components/telegram';
import { ErrorNote, FieldError, Loaded } from '../../../components/ui';
import { del, get, patch } from '../../../lib/api';
import { LanguagePicker, t } from '../../../lib/i18n';
import { useSession } from '../../../lib/session';
import type { StoreRow } from '../../../lib/types';
import { useAction, useLoad } from '../../../lib/use-load';

/** MANUAL C3: name, mobile number, language, the stores joined, and sign out. */
export default function Settings() {
  return useSession().guest ? <GuestSettings /> : <MemberSettings />;
}

/**
 * Decided 2026-12-15 (owner, guest mode): a guest gets the language and adding the app to the
 * home screen; the account parts (name, number, stores, Telegram) wait for an account.
 */
function GuestSettings() {
  const { setLanguage } = useSession();
  return (
    <div className="stack">
      <header className="top">
        <h1>{t('Settings')}</h1>
      </header>
      <div className="card row between">
        <span>{t('Language')}</span>
        <LanguagePicker onChange={setLanguage} />
      </div>
      <InstallCard />
      <section className="card stack" data-testid="guest-account">
        <b>{t('Your account')}</b>
        <span className="muted">
          {t('Sign in to see every store you joined, your coupons and your transfers.')}
        </span>
        <AuthButtons next="/app/settings" />
      </section>
    </div>
  );
}

function MemberSettings() {
  const { me, reloadMe, signOut, setLanguage } = useSession();
  const router = useRouter();
  const [name, setName] = useState(me?.name ?? '');
  const [phone, setPhone] = useState(me?.phone ?? '');
  const [holder, setHolder] = useState(me?.bankHolderName ?? '');
  const [saved, setSaved] = useState(false);
  const act = useAction();
  const stores = useLoad(() => get<{ stores: StoreRow[] }>('/client/stores'));
  const leave = useAction();

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    await act.run(async () => {
      await patch('/client/me', { name: name.trim(), phone, bankHolderName: holder.trim() });
      const m = await reloadMe();
      if (m) setPhone(m.phone);
      setSaved(true);
    });
  }

  if (!me) return null;
  return (
    <div className="stack">
      <header className="top">
        <h1>{t('Settings')}</h1>
      </header>
      <form className="card form" onSubmit={save}>
        <label>
          {t('Name')}
          <input value={name} onChange={(e) => setName(e.target.value)} required />
          <FieldError fields={act.fields} name="name" />
        </label>
        <label>
          {t('Mobile number')}
          <input
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
          />
          <FieldError fields={act.fields} name="phone" />
          <span className="muted small">
            {me.phoneVerified
              ? t('Confirmed')
              : t('Not confirmed yet (text-message codes come soon).')}
          </span>
        </label>
        <label>
          {t('Name on your transfers')}
          <input
            value={holder}
            maxLength={60}
            placeholder={t('e.g. KIM MINJUN')}
            onChange={(e) => setHolder(e.target.value)}
          />
          <FieldError fields={act.fields} name="bankHolderName" />
          <span className="muted small">
            {t('As your bank shows it to the store, so staff can match your transfers.')}
          </span>
        </label>
        <label>
          {t('Email')}
          <input value={me.email ?? ''} disabled />
        </label>
        <ErrorNote error={act.error} />
        {saved ? <div className="notice ok">{t('Saved.')}</div> : null}
        <button disabled={act.busy}>{act.busy ? t('Saving…') : t('Save')}</button>
      </form>
      <div className="card row between">
        <span>{t('Language')}</span>
        <LanguagePicker onChange={setLanguage} />
      </div>
      <InstallCard />
      <TelegramCard />
      <section className="stack">
        <h2>{t('Your stores')}</h2>
        <Loaded
          state={stores}
          isEmpty={(d) => d.stores.length === 0}
          empty={t('You have not joined a store yet.')}
        >
          {(d) => (
            <div className="list">
              {d.stores.map((s) => (
                <div className="list-row" key={s.id}>
                  <span className="grow">{s.name}</span>
                  <button
                    className="ghost"
                    disabled={leave.busy}
                    onClick={() => {
                      if (
                        !window.confirm(
                          t('Leave {name}? Your purchases and coupons stay.', { name: s.name }),
                        )
                      )
                        return;
                      void leave.run(async () => {
                        await del(`/client/stores/${s.id}`);
                        await stores.reload();
                      });
                    }}
                  >
                    {t('Leave')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </Loaded>
        <ErrorNote error={leave.error} />
      </section>
      <button
        className="ghost"
        onClick={() => {
          void signOut().then(() => router.replace('/signin'));
        }}
        data-testid="sign-out"
      >
        {t('Sign out')}
      </button>
      <p className="small" style={{ textAlign: 'center', margin: 0 }}>
        <Link href="/privacy">{t('Privacy policy')}</Link>
      </p>
      <DeleteAccount onDeleted={() => void signOut().then(() => router.replace('/signin'))} />
    </div>
  );
}
