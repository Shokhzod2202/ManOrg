import { type Href, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { joinTarget } from '../shared';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { useAction } from '../lib/use-load';
import { Icon, type IconName } from '../ui/icon';
import { Btn, Card, ErrorNote, Field, H1, H2, Muted, Notice, Row, Txt } from '../ui/kit';
import { C } from '../ui/theme';
import { AuthButtons } from './guest';
import { LanguagePicker } from './pieces';
import { PosterScanner } from './scanner';

/** Opens a store by its QR poster or its link. */
function OpenStore({ title }: { title: string }) {
  const router = useRouter();
  const [link, setLink] = useState('');
  const [bad, setBad] = useState(false);
  const open = (text: string, qr: boolean) => {
    const to = joinTarget(text);
    setBad(!to);
    if (to) router.push(`/join/${to.storeId}/${to.token}${qr ? '?src=qr' : ''}` as Href);
  };
  return (
    <Card testID="open-store">
      <H2>{title}</H2>
      <Muted>{t('Stores that use Haydar have a QR poster at the door, or send you a link.')}</Muted>
      <PosterScanner onCode={(c) => open(c, true)} />
      <Field
        label={t('Or paste the store’s link')}
        value={link}
        onChangeText={setLink}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        onSubmitEditing={() => open(link, false)}
        testID="welcome-link"
      />
      <Btn
        kind="ghost"
        label={t('Open')}
        disabled={!link.trim()}
        onPress={() => open(link, false)}
      />
      {bad ? (
        <Notice kind="error">
          {t('That is not a store link. Scan the QR poster, or ask the store for its link.')}
        </Notice>
      ) : null}
    </Card>
  );
}

function HowItWorks() {
  const steps: [IconName, string][] = [
    ['scan', t('Scan each item as you pick it up.')],
    ['tag', t('Pay by bank transfer or a coupon, right on your phone.')],
    ['receipt', t('Show your pass at the door and go.')],
  ];
  return (
    <Card>
      <H2>{t('How it works')}</H2>
      {steps.map(([icon, text]) => (
        <Row key={icon} gap={12}>
          <Icon name={icon} color={C.green} />
          <Txt style={{ flex: 1 }}>{text}</Txt>
        </Row>
      ))}
    </Card>
  );
}

/** A guest with no store yet: what HayPay does first, then how to open a store. */
export function GuestWelcome() {
  return (
    <>
      <View testID="guest-welcome" style={{ gap: 4 }}>
        <H1>{t('Welcome!')}</H1>
        <Txt color={C.muted}>
          {t('Shop without the queue: scan, pay on your phone and walk out.')}
        </Txt>
      </View>
      <OpenStore title={t('Open a store')} />
      <HowItWorks />
      <Card>
        <H2>{t('Already have an account?')}</H2>
        <AuthButtons next="/scan" />
      </Card>
      <Card>
        <Txt w={600}>{t('Language')}</Txt>
        <LanguagePicker />
      </Card>
    </>
  );
}

/** Signed in, no store yet: the one step left, with what is done already ticked. */
export function Welcome() {
  const { me, reloadMe } = useSession();
  const [name, setName] = useState(me?.name ?? '');
  const act = useAction();
  if (!me) return null;
  const steps = [
    [true, t('Account created')],
    [true, t('Mobile number added')],
    [false, t('Join your first store')],
  ] as const;
  const done = steps.filter(([d]) => d).length;
  const save = () =>
    act.run(async () => {
      await api.patch('/client/me', { name: name.trim() });
      await reloadMe();
    });
  return (
    <>
      <View testID="welcome" style={{ gap: 4 }}>
        <H1>{t('Welcome, {name}!', { name: me.name.split(/\s+/)[0] })}</H1>
        <Txt color={C.muted}>
          {t('Shop without the queue: scan, pay on your phone and walk out.')}
        </Txt>
      </View>
      <Card>
        <Row between>
          <H2>{t('Getting started')}</H2>
          <Muted>{t('{done} of {all} done', { done, all: steps.length })}</Muted>
        </Row>
        <View
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: steps.length, now: done }}
          style={{ height: 8, borderRadius: 4, backgroundColor: C.greenSoft }}
        >
          <View
            style={{
              height: 8,
              borderRadius: 4,
              backgroundColor: C.green,
              width: `${(done / steps.length) * 100}%`,
            }}
          />
        </View>
        {steps.map(([d, label]) => (
          <Row key={label}>
            <View
              style={{
                width: 22,
                height: 22,
                borderRadius: 11,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: d ? C.green : C.card,
                borderWidth: d ? 0 : 2,
                borderColor: C.line,
              }}
            >
              {d ? <Icon name="check" size={14} color={C.white} /> : null}
            </View>
            <Txt w={d ? 500 : 700}>{label}</Txt>
          </Row>
        ))}
      </Card>
      <OpenStore title={t('Join your first store')} />
      <Card>
        <H2>{t('Make it yours')}</H2>
        <Field
          label={t('Your name, as stores see it')}
          value={name}
          onChangeText={setName}
          autoComplete="name"
        />
        <ErrorNote error={act.error} />
        <Btn
          kind="ghost"
          label={t('Save')}
          busy={act.busy}
          disabled={!name.trim() || name.trim() === me.name}
          onPress={() => void save()}
        />
        <Txt w={600}>{t('Language')}</Txt>
        <LanguagePicker />
      </Card>
      <HowItWorks />
    </>
  );
}
