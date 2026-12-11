'use client';
/**
 * Decided 2026-12-11: a store admin confirms bank transfers from deposit SMS forwarded by their
 * Android phone. The link and secret are copied into SMS Forwarder or MacroDroid. Turning it on
 * never rejects a transfer; anything that is not an exact unique match stays in To check.
 */
import { useEffect, useState } from 'react';
import { ErrorNote, FieldError, Loaded } from './ui';
import { get, post, put } from '../lib/api';
import { won } from '../lib/format';
import { mark, t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';

const BANKS: { id: string; label: string }[] = [
  { id: 'kb', label: mark('KB Kookmin') },
  { id: 'shinhan', label: mark('Shinhan') },
  { id: 'woori', label: mark('Woori') },
  { id: 'hana', label: mark('Hana') },
  { id: 'nh', label: mark('NH Nonghyup') },
  { id: 'ibk', label: mark('IBK') },
  { id: 'kakaobank', label: mark('KakaoBank') },
  { id: 'toss', label: mark('Toss Bank') },
  { id: 'other', label: mark('Other (generic)') },
];

const RESULT: Record<string, string> = {
  approved: mark('Approved'),
  ambiguous: mark('Needs a person'),
  unmatched: mark('No matching transfer'),
  unparsed: mark('Not a deposit'),
  disabled: mark('Auto-confirm was off'),
};

interface Message {
  id: string;
  receivedAt: string;
  amount: number | null;
  depositor: string | null;
  result: string;
  kind: 'purchase' | 'coupon' | null;
  receiptNo: string | null;
}

interface Settings {
  bank: string | null;
  suggestedBank: string | null;
  enabled: boolean;
  windowHours: number;
  configured: boolean;
  webhookUrl: string | null;
  secret: string | null;
  messages: Message[];
}

async function copy(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

export function BankSmsSection() {
  const state = useLoad(() => get<{ settings: Settings }>('/checkout/bank-sms'));
  const act = useAction();
  const [bank, setBank] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [copied, setCopied] = useState<'url' | 'secret' | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const s = state.data?.settings;
    if (!s || bank !== null) return;
    setBank(s.bank ?? s.suggestedBank ?? 'other');
    setEnabled(s.enabled);
  }, [state.data, bank]);

  const settings = state.data?.settings;
  const ready = !!settings?.webhookUrl && !!settings.secret;

  const generate = async () => {
    if (settings?.configured) {
      const ok = window.confirm(
        t('The link on your phone will stop working until you paste the new one. Regenerate it?'),
      );
      if (!ok) return;
    }
    const next = await act.run(() => post<{ settings: Settings }>('/checkout/bank-sms/regenerate'));
    if (next) state.setData(next);
  };

  const save = async () => {
    if (!bank) return;
    const next = await act.run(() =>
      put<{ settings: Settings }>('/checkout/bank-sms', { bank, enabled }),
    );
    if (next) {
      state.setData(next);
      setSaved(true);
      setTimeout(() => setSaved(false), 1600);
    }
  };

  const onCopy = async (which: 'url' | 'secret', value: string) => {
    const ok = await copy(value);
    if (!ok) {
      act.setError(t('Copy did not work here. Select the text and copy it.'));
      return;
    }
    setCopied(which);
    setTimeout(() => setCopied(null), 1600);
  };

  return (
    <section className="card stack" data-testid="bank-sms">
      <h2>{t('Bank transfer auto-confirm')}</h2>
      <Loaded state={state}>
        {(d) => (
          <>
            <p className="muted small">
              {t(
                'When a deposit matches one pending transfer exactly, the same amount and the same sender name, and it is the only one in the last {hours} hours, it is approved on its own. Anything unclear stays in To check, marked SMS received. A transfer is never rejected from a message.',
                { hours: d.settings.windowHours },
              )}
            </p>
            <p className="small" data-testid="bank-sms-step">
              {!d.settings.configured
                ? t('Step 1 of 3: generate the link.')
                : !d.settings.enabled
                  ? t(
                      'Step 2 of 3: paste the link into SMS Forwarder or MacroDroid, then turn auto-confirm on.',
                    )
                  : t(
                      'On. A matching deposit is approved on its own. You still tick it off in Transfers.',
                    )}
            </p>
            <label>
              {t('Your bank')}
              <select
                value={bank ?? 'other'}
                onChange={(e) => setBank(e.target.value)}
                data-testid="bank-sms-bank"
              >
                {BANKS.map((b) => (
                  <option key={b.id} value={b.id}>
                    {t(b.label)}
                  </option>
                ))}
              </select>
            </label>
            <label className="switch-row">
              <span>
                {t('Auto-confirm matching deposits')}
                <span className="muted small co-switch-sub">
                  {enabled
                    ? t('On. Matching deposits are approved on their own.')
                    : t('Off until the link is on your phone.')}
                </span>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={enabled}
                disabled={!d.settings.configured && !enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                data-testid="bank-sms-enabled"
              />
            </label>
            <div className="row">
              <button type="button" onClick={() => void save()} disabled={act.busy || !bank}>
                {saved ? t('Saved') : t('Save')}
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() => void generate()}
                disabled={act.busy}
                data-testid="bank-sms-generate"
              >
                {d.settings.configured ? t('Regenerate') : t('Generate link and secret')}
              </button>
            </div>
            <FieldError fields={act.fields} name="bank" />
            <ErrorNote error={act.error} />
            {d.settings.configured && !ready ? (
              <p className="notice" data-testid="bank-sms-unreadable">
                {t('The saved webhook secret cannot be read. Generate a new link.')}
              </p>
            ) : null}
            {ready ? (
              <div className="stack" data-testid="bank-sms-secret">
                <label>
                  {t('Webhook URL')}
                  <input readOnly value={d.settings.webhookUrl ?? ''} data-testid="bank-sms-url" />
                </label>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => void onCopy('url', d.settings.webhookUrl ?? '')}
                >
                  {copied === 'url' ? t('Copied') : t('Copy')}
                </button>
                <label>
                  {t('Secret')}
                  <input readOnly value={d.settings.secret ?? ''} data-testid="bank-sms-token" />
                </label>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => void onCopy('secret', d.settings.secret ?? '')}
                >
                  {copied === 'secret' ? t('Copied') : t('Copy')}
                </button>
                <p className="muted small">
                  {t(
                    'On your Android phone, SMS Forwarder or MacroDroid sends the bank SMS or the bank app notification as an HTTP POST to this URL. The token in the URL is the secret. A header Authorization Bearer with the secret, or X-Bank-Sms-Signature sha256= and the HMAC of the raw body, works too.',
                  )}
                </p>
              </div>
            ) : null}
            <h3 className="sub-head">{t('Recent messages')}</h3>
            {d.settings.messages.length === 0 ? (
              <p className="muted small" data-testid="bank-sms-empty">
                {t('No bank messages yet. When your phone forwards a deposit, it shows here.')}
              </p>
            ) : (
              <div className="stack">
                {d.settings.messages.map((m) => (
                  <div key={m.id} className="list-row" data-testid="bank-sms-row">
                    <span className="grow">
                      <b>{m.amount != null ? won(m.amount) : t('Not a deposit')}</b>
                      {m.depositor ? (
                        <span className="muted small">
                          {t('Depositor')} {m.depositor}
                        </span>
                      ) : null}
                      <span className="muted small">
                        {t(RESULT[m.result] ?? m.result)}
                        {m.receiptNo
                          ? ` · ${t('Matched order')} ${m.kind === 'coupon' ? t('Coupon') : ''} #${m.receiptNo}`
                          : ''}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </Loaded>
    </section>
  );
}
