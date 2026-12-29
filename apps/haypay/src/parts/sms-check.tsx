import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking } from 'react-native';
import type { Purchase } from '../shared';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { useAction } from '../lib/use-load';
import { Btn, Card, ErrorNote, LinkBtn, Muted, Notice, Row, Txt } from '../ui/kit';
import { C } from '../ui/theme';
import { addProof, type Proof, ProofPicker, SenderName } from './proof';

/** How long to wait for the bank's message before asking the client. */
const WAIT_MS = 60_000;

/**
 * After "I have sent it" at a store that confirms transfers from its bank's messages: a minute of
 * checking, then "is this the name?", then a screenshot for a check by hand with a waiting pass. A
 * late message still confirms it at any step.
 */
export function SmsCheck({
  purchase: p,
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
  const [deadline, setDeadline] = useState(() => Date.now() + WAIT_MS);
  const [now, setNow] = useState(() => Date.now());
  const [step, setStep] = useState<'ask' | 'fix' | 'proof'>('ask');
  const [corrected, setCorrected] = useState(false);
  const [name, setName] = useState(p.senderName ?? '');
  const [proof, setProof] = useState<Proof | null>(null);
  const checking = now < deadline;
  useEffect(() => {
    if (!checking) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [checking]);

  const fixName = () =>
    act.run(async () => {
      const r = await api.post<{ purchase: Purchase }>(`/client/purchases/${p.id}/sender-name`, {
        senderName: name.trim(),
      });
      onChange(r.purchase);
      if (r.purchase.status === 'pending_payment') {
        setCorrected(true);
        setStep('proof');
        setDeadline(Date.now() + WAIT_MS);
        setNow(Date.now());
      }
    });
  const askManual = () =>
    act.run(async () => {
      if (!proof) return;
      const r = await api.post<{ purchase: Purchase }>(
        `/client/purchases/${p.id}/manual-check`,
        addProof(new FormData(), proof),
      );
      onChange(r.purchase);
    });

  if (p.manualCheckAt)
    return (
      <Card testID="manual-check" style={{ alignItems: 'center' }}>
        <Txt size={34}>🕓</Txt>
        <Txt w={700} center>
          {t('The store will check your transfer by hand and contact you.')}
        </Txt>
        {p.pass?.usedAt ? (
          <Muted center>
            {t(
              'You showed the waiting pass at the door. This page turns Paid when the store confirms it.',
            )}
          </Muted>
        ) : (
          <>
            <Muted center>
              {t(
                'You can leave with your items: show the waiting pass at the door. This page turns Paid when the store confirms it.',
              )}
            </Muted>
            <Btn
              kind="gold"
              label={t('Show waiting pass')}
              busy={passBusy}
              onPress={onWaitingPass}
              testID="show-waiting-pass"
            />
          </>
        )}
        <SeeProof purchase={p} />
      </Card>
    );
  if (checking)
    return (
      <Card testID="sms-checking" style={{ alignItems: 'center' }}>
        <ActivityIndicator size="large" color={C.green} />
        <Txt w={700} center>
          {t('Checking your payment…')}
        </Txt>
        <Muted center>
          {t(
            'We are matching your transfer with the bank’s message. This takes up to a minute. Keep your items with you until it says Paid.',
          )}
        </Muted>
        <Muted>
          {t('{seconds} s', { seconds: Math.max(0, Math.ceil((deadline - now) / 1000)) })}
        </Muted>
      </Card>
    );
  return (
    <Card testID="sms-failed">
      <Notice kind="error">{t('Your payment could not be confirmed automatically yet.')}</Notice>
      {step === 'ask' ? (
        <>
          <Txt>{t('Did you send the money from this name?')}</Txt>
          <Txt size={20} w={800}>
            {p.senderName}
          </Txt>
          <Row>
            <Btn
              style={{ flex: 1 }}
              label={t('Yes')}
              onPress={() => setStep('proof')}
              testID="sms-name-yes"
            />
            <Btn
              style={{ flex: 1 }}
              kind="ghost"
              label={t('Correct the name')}
              onPress={() => {
                setName(p.senderName ?? '');
                setStep('fix');
              }}
            />
          </Row>
        </>
      ) : null}
      {step === 'fix' ? (
        <>
          <SenderName value={name} onChange={setName} remembered="" disabled={act.busy} />
          <ErrorNote error={act.error} />
          <Btn
            label={t('Check again')}
            busy={act.busy}
            disabled={!name.trim()}
            onPress={() => void fixName()}
          />
          <Btn kind="ghost" label={t('Back')} onPress={() => setStep('ask')} />
        </>
      ) : null}
      {step === 'proof' ? (
        <>
          <Txt>
            {corrected
              ? t('Still not confirmed with the new name.')
              : t('Then the store will check it by hand.')}{' '}
            {t(
              'Add a screenshot of your transfer. The store checks it later and contacts you; you get a waiting pass to leave with your items.',
            )}
          </Txt>
          <ProofPicker
            value={proof}
            onChange={setProof}
            hint={t('Required for the manual check.')}
            disabled={act.busy}
          />
          <ErrorNote error={act.error} />
          <Btn
            label={t('Send for checking')}
            busy={act.busy}
            disabled={!proof}
            onPress={() => void askManual()}
            testID="ask-manual"
          />
        </>
      ) : null}
    </Card>
  );
}

export function SeeProof({ purchase: p }: { purchase: Purchase }) {
  const url = p.proof?.url;
  return url ? (
    <LinkBtn
      label={t('See the proof you sent')}
      onPress={() => void Linking.openURL(url).catch(() => undefined)}
    />
  ) : null;
}
