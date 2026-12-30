'use client';
import { type FormEvent, useState } from 'react';
import { get, post } from '../lib/api';
import { t } from '../lib/i18n';
import { useAction } from '../lib/use-load';
import { ErrorNote, FieldError } from './ui';

interface Check {
  hasPassword: boolean;
  ownedAlone: { id: string; name: string }[];
  leaving: { id: string; name: string }[];
  balances: { storeId: string; storeName: string; coupons: number; points: number }[];
  unfinished: number;
}

/**
 * Decided 2026-12-29 (owner, native apps plan): everyone can delete their own account, as the app
 * stores require. It says first what stops it and what is lost; the server checks the same.
 */
export function DeleteAccount({ onDeleted }: { onDeleted: () => void }) {
  const [check, setCheck] = useState<Check | null>(null);
  const [password, setPassword] = useState('');
  const [giveUp, setGiveUp] = useState(false);
  const act = useAction();

  if (!check)
    return (
      <div className="stack" data-testid="delete-account">
        <button
          type="button"
          className="ghost"
          disabled={act.busy}
          onClick={() =>
            void act
              .run(() => get<Check>('/me/deletion', { org: null }))
              .then((c) => (c ? setCheck(c) : undefined))
          }
          data-testid="delete-account-open"
        >
          {t('Delete my account')}
        </button>
        <ErrorNote error={act.error} />
      </div>
    );

  async function submit(e: FormEvent) {
    e.preventDefault();
    const done = await act.run(() =>
      post<{ deleted: boolean }>(
        '/me/delete',
        {
          ...(check?.hasPassword ? { password } : {}),
          giveUpBalance: giveUp,
        },
        { org: null },
      ),
    );
    if (done) onDeleted();
  }
  const stopped = check.ownedAlone.length > 0 || check.unfinished > 0;
  return (
    <form className="card form" onSubmit={submit} data-testid="delete-account">
      <h2>{t('Delete my account')}</h2>
      {check.ownedAlone.length ? (
        <p className="notice" data-testid="delete-account-owner">
          {t(
            'You are the only owner of {names}. Hand ownership to someone first, or delete the organization.',
            { names: check.ownedAlone.map((o) => o.name).join(', ') },
          )}
        </p>
      ) : null}
      {check.unfinished ? (
        <p className="notice" data-testid="delete-account-unfinished">
          {t(
            'A payment, coupon order or refund is not finished yet. Cancel it or wait for the store.',
          )}
        </p>
      ) : null}
      {stopped ? null : (
        <>
          <p className="small">
            {t(
              'Your name, email, phone number and picture are erased now, and you are signed out everywhere. This cannot be undone.',
            )}
          </p>
          <p className="muted small">
            {t('Payment, purchase, order and shift records stay with the store or organization.')}
          </p>
          {check.leaving.length ? (
            <p className="small">
              {t('You leave {names}.', { names: check.leaving.map((o) => o.name).join(', ') })}
            </p>
          ) : null}
          {check.balances.length ? (
            <div className="notice" data-testid="delete-account-balances">
              {check.balances.map((b) => (
                <div key={b.storeId}>
                  {b.storeName}:{' '}
                  {[
                    b.coupons
                      ? t('{amount} won in coupons', { amount: b.coupons.toLocaleString('en-US') })
                      : '',
                    b.points
                      ? t('{amount} points', { amount: b.points.toLocaleString('en-US') })
                      : '',
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </div>
              ))}
              <label className="check">
                <input
                  type="checkbox"
                  checked={giveUp}
                  onChange={(e) => setGiveUp(e.target.checked)}
                />{' '}
                {t('I give up this money and these points.')}
              </label>
            </div>
          ) : null}
          {check.hasPassword ? (
            <label>
              {t('Your password')}
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
              <FieldError fields={act.fields} name="password" />
            </label>
          ) : null}
        </>
      )}
      <ErrorNote error={act.error} />
      <div className="row wrap">
        <button type="button" className="ghost" onClick={() => setCheck(null)}>
          {t('Keep my account')}
        </button>
        {stopped ? null : (
          <button
            className="danger"
            disabled={
              act.busy || (check.hasPassword && !password) || (check.balances.length > 0 && !giveUp)
            }
            data-testid="delete-account-yes"
          >
            {t('Delete for good')}
          </button>
        )}
      </div>
    </form>
  );
}
