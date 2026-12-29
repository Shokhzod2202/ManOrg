import { useState } from 'react';
import { Switch } from 'react-native';
import { api } from '../lib/api';
import { grouped } from '../lib/format';
import { t } from '../lib/i18n';
import { useAction } from '../lib/use-load';
import { Btn, Card, ErrorNote, Field, H2, LinkBtn, Muted, Notice, Row, Txt } from '../ui/kit';
import { C } from '../ui/theme';

interface Check {
  hasPassword: boolean;
  ownedAlone: { id: string; name: string }[];
  leaving: { id: string; name: string }[];
  balances: { storeId: string; storeName: string; coupons: number; points: number }[];
  unfinished: number;
}

/** Everyone can delete their own account here: first what stops it and what is lost, then yes. */
export function DeleteAccount({ onDeleted }: { onDeleted: () => void }) {
  const [check, setCheck] = useState<Check | null>(null);
  const [password, setPassword] = useState('');
  const [giveUp, setGiveUp] = useState(false);
  const act = useAction();
  if (!check)
    return (
      <Row style={{ justifyContent: 'center', paddingVertical: 8 }} wrap>
        <LinkBtn
          label={t('Delete my account')}
          color={C.red}
          disabled={act.busy}
          testID="delete-account-open"
          onPress={() =>
            void act.run(() => api.get<Check>('/me/deletion')).then((c) => c && setCheck(c))
          }
        />
        <ErrorNote error={act.error} />
      </Row>
    );
  const stopped = check.ownedAlone.length > 0 || check.unfinished > 0;
  const submit = () =>
    act
      .run(() =>
        api.post<{ deleted: boolean }>('/me/delete', {
          ...(check.hasPassword ? { password } : {}),
          giveUpBalance: giveUp,
        }),
      )
      .then((r) => r && onDeleted());
  return (
    <Card testID="delete-account">
      <H2>{t('Delete my account')}</H2>
      {check.ownedAlone.length ? (
        <Notice>
          {t(
            'You are the only owner of {names}. Hand ownership to someone first, or delete the organization.',
            { names: check.ownedAlone.map((o) => o.name).join(', ') },
          )}
        </Notice>
      ) : null}
      {check.unfinished ? (
        <Notice>
          {t(
            'A payment, coupon order or refund is not finished yet. Cancel it or wait for the store.',
          )}
        </Notice>
      ) : null}
      {stopped ? null : (
        <>
          <Txt>
            {t(
              'Your name, email, phone number and picture are erased now, and you are signed out everywhere. This cannot be undone.',
            )}
          </Txt>
          <Muted>
            {t('Payment, purchase, order and shift records stay with the store or organization.')}
          </Muted>
          {check.leaving.length ? (
            <Txt>
              {t('You leave {names}.', { names: check.leaving.map((o) => o.name).join(', ') })}
            </Txt>
          ) : null}
          {check.balances.length ? (
            <Notice>
              {check.balances.map((b) => (
                <Txt key={b.storeId} size={14} w={600} color={C.goldInk}>
                  {b.storeName}:{' '}
                  {[
                    b.coupons ? t('{amount} won in coupons', { amount: grouped(b.coupons) }) : '',
                    b.points ? t('{amount} points', { amount: grouped(b.points) }) : '',
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </Txt>
              ))}
              <Row between>
                <Txt size={14} style={{ flex: 1 }}>
                  {t('I give up this money and these points.')}
                </Txt>
                <Switch
                  value={giveUp}
                  onValueChange={setGiveUp}
                  accessibilityLabel={t('I give up this money and these points.')}
                />
              </Row>
            </Notice>
          ) : null}
          {check.hasPassword ? (
            <Field
              label={t('Your password')}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="current-password"
              error={act.fields.password?.[0]}
            />
          ) : null}
        </>
      )}
      <ErrorNote error={act.error} />
      <Btn kind="ghost" label={t('Keep my account')} onPress={() => setCheck(null)} />
      {stopped ? null : (
        <Btn
          kind="danger"
          label={t('Delete for good')}
          busy={act.busy}
          disabled={(check.hasPassword && !password) || (check.balances.length > 0 && !giveUp)}
          onPress={() => void submit()}
          testID="delete-account-yes"
        />
      )}
    </Card>
  );
}
