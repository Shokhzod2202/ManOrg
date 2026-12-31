'use client';
import { useEffect, useState } from 'react';
import { post } from '../lib/api';
import { t } from '../lib/i18n';
import type { Purchase } from '../lib/types';
import { useAction } from '../lib/use-load';
import { type ProofFile, SenderName, TransferProof } from './transfer-proof';
import { ErrorNote } from './ui';

/** Decided 2026-12-16 (owner): how long to wait for the bank SMS before asking the client. */
export const SMS_WAIT_MS = 60_000;

/**
 * Decided 2026-12-16 (owner): after "I have sent it" at a store that confirms transfers from its
 * bank SMS. For a minute it checks (the page reloads by itself, and a matching SMS turns it Paid).
 * Then it asks whether the name is right: Yes, or correct it, which matches the received SMS again.
 * If it is still not confirmed, the client adds a screenshot for a manual check, the store is told,
 * and a waiting pass lets them leave. A late SMS still confirms it at any step.
 */
export function SmsCheck({
  purchase,
  onChange,
  onWaitingPass,
  passBusy,
}: {
  purchase: Purchase;
  onChange: (p: Purchase) => void;
  onWaitingPass: () => void;
  passBusy: boolean;
}) {
  const act = useAction();
  // The minute is counted on this device from when this page saw the transfer sent (or the name
  // corrected), so a wrong phone clock cannot skip it.
  const [deadline, setDeadline] = useState(() => Date.now() + SMS_WAIT_MS);
  const [now, setNow] = useState(() => Date.now());
  const [step, setStep] = useState<'ask' | 'fix' | 'proof'>('ask');
  const [corrected, setCorrected] = useState(false);
  const [name, setName] = useState(purchase.senderName ?? '');
  const [proof, setProof] = useState<ProofFile | null>(null);
  const checking = now < deadline;
  useEffect(() => {
    if (!checking) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [checking]);

  const fixName = () =>
    act.run(async () => {
      const res = await post<{ purchase: Purchase }>(
        `/client/purchases/${purchase.id}/sender-name`,
        { senderName: name.trim() },
      );
      onChange(res.purchase);
      if (res.purchase.status === 'pending_payment') {
        // Not matched yet: wait one more minute for the SMS, then go to the screenshot.
        setCorrected(true);
        setStep('proof');
        setDeadline(Date.now() + SMS_WAIT_MS);
        setNow(Date.now());
      }
    });
  const askManual = () =>
    act.run(async () => {
      if (!proof) return;
      const form = new FormData();
      form.set('proof', proof.blob, proof.name);
      const res = await post<{ purchase: Purchase }>(
        `/client/purchases/${purchase.id}/manual-check`,
        form,
      );
      onChange(res.purchase);
    });

  if (purchase.manualCheckAt) {
    return (
      <section className="card status-card" data-testid="manual-check">
        <span className="mark" aria-hidden="true">
          🕓
        </span>
        <strong>{t('The store will check your transfer by hand and contact you.')}</strong>
        {purchase.pass?.usedAt ? (
          <span className="muted small" data-testid="waiting-pass-used">
            {t(
              'You showed the waiting pass at the door. This page turns Paid when the store confirms it.',
            )}
          </span>
        ) : (
          <>
            <span className="muted small">
              {t(
                'You can leave with your items: show the waiting pass at the door. This page turns Paid when the store confirms it.',
              )}
            </span>
            <button onClick={onWaitingPass} disabled={passBusy} data-testid="show-waiting-pass">
              {t('Show waiting pass')}
            </button>
          </>
        )}
        {purchase.proof ? (
          <a className="small" href={purchase.proof.url} target="_blank" rel="noreferrer">
            {t('See the proof you sent')}
          </a>
        ) : null}
      </section>
    );
  }

  if (checking) {
    return (
      <section className="card status-card" data-testid="sms-checking">
        <span className="spinner" aria-hidden="true" />
        <strong>{t('Checking your payment…')}</strong>
        <span className="muted small">
          {purchase.payLaterAt
            ? t('We are matching your transfer with the bank’s message. This takes up to a minute.')
            : t(
                'We are matching your transfer with the bank’s message. This takes up to a minute. Keep your items with you until it says Paid.',
              )}
        </span>
        <span className="muted small" data-testid="sms-checking-left">
          {t('{seconds} s', { seconds: Math.max(0, Math.ceil((deadline - now) / 1000)) })}
        </span>
      </section>
    );
  }

  return (
    <section className="card stack" data-testid="sms-failed">
      <div className="notice error">
        {t('Your payment could not be confirmed automatically yet.')}
      </div>
      {step === 'ask' ? (
        <>
          <p style={{ margin: 0 }}>{t('Did you send the money from this name?')}</p>
          <strong className="sms-name" data-testid="sms-name">
            {purchase.senderName}
          </strong>
          <div className="row wrap">
            <button onClick={() => setStep('proof')} data-testid="sms-name-yes">
              {t('Yes')}
            </button>
            <button
              className="ghost"
              onClick={() => {
                setName(purchase.senderName ?? '');
                setStep('fix');
              }}
              data-testid="sms-name-fix"
            >
              {t('Correct the name')}
            </button>
          </div>
        </>
      ) : null}
      {step === 'fix' ? (
        <>
          <SenderName value={name} onChange={setName} remembered="" disabled={act.busy} />
          <ErrorNote error={act.error} />
          <div className="row wrap">
            <button
              onClick={() => void fixName()}
              disabled={act.busy || !name.trim()}
              data-testid="sms-name-save"
            >
              {t('Check again')}
            </button>
            <button className="ghost" onClick={() => setStep('ask')} disabled={act.busy}>
              {t('Back')}
            </button>
          </div>
        </>
      ) : null}
      {step === 'proof' ? (
        <>
          <p style={{ margin: 0 }}>
            {corrected
              ? t('Still not confirmed with the new name.')
              : t('Then the store will check it by hand.')}{' '}
            {t(
              'Add a screenshot of your transfer. The store checks it later and contacts you; you get a waiting pass to leave with your items.',
            )}
          </p>
          <TransferProof
            value={proof}
            onChange={setProof}
            disabled={act.busy}
            hint={t('Required for the manual check.')}
          />
          <ErrorNote error={act.error} />
          <button
            onClick={() => void askManual()}
            disabled={act.busy || !proof}
            data-testid="manual-check-send"
          >
            {t('Send for checking')}
          </button>
        </>
      ) : null}
    </section>
  );
}
