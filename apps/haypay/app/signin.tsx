import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { api, ApiError } from '../src/lib/api';
import { t } from '../src/lib/i18n';
import { rememberedPhone, rememberPhone } from '../src/lib/phone-hint';
import { useSession } from '../src/lib/session';
import { useAction } from '../src/lib/use-load';
import { AuthFrame, safeNext } from '../src/parts/auth-frame';
import { Btn, ErrorNote, Field, H1, H2, LinkBtn, Muted, Row, Txt } from '../src/ui/kit';

export default function SignIn() {
  const { next, email } = useLocalSearchParams<{ next?: string; email?: string }>();
  const router = useRouter();
  const { notClient, signIn } = useSession();
  const [id, setId] = useState(email ?? '');
  const [password, setPassword] = useState('');
  const act = useAction();
  const go = () => router.dismissTo(safeNext(next) as Href);
  const submit = () =>
    act.run(async () => {
      try {
        if (await signIn(id, password)) go();
      } catch (e) {
        // One answer for a wrong number, email or password.
        if (e instanceof ApiError && e.status === 401)
          throw new ApiError(401, e.code, t('The mobile number, email or password is incorrect.'));
        throw e;
      }
    });
  return (
    <AuthFrame>
      {notClient ? (
        <StartShopping onDone={go} />
      ) : (
        <>
          <H1>{t('Sign in')}</H1>
          <Muted>{t('Scan, pay and show your pass with HayPay.')}</Muted>
          <Field
            label={t('Mobile number or email')}
            value={id}
            onChangeText={setId}
            autoComplete="username"
            textContentType="username"
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="010-1234-5678"
            testID="sign-in-id"
          />
          <Field
            label={t('Password')}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            onSubmitEditing={() => void submit()}
            returnKeyType="go"
            testID="sign-in-password"
          />
          <ErrorNote error={act.error} />
          <Btn
            label={t('Sign in')}
            busy={act.busy}
            disabled={!id.trim() || !password}
            onPress={() => void submit()}
            testID="sign-in"
          />
          <Row between wrap>
            <LinkBtn label={t('Forgot password?')} onPress={() => router.push('/forgot')} />
            <LinkBtn
              label={t('Create an account')}
              onPress={() => router.replace({ pathname: '/signup', params: next ? { next } : {} })}
            />
          </Row>
          <Btn
            kind="ghost"
            label={t('Look around without an account')}
            onPress={() => router.dismissTo('/scan')}
            testID="look-around"
          />
        </>
      )}
    </AuthFrame>
  );
}

/** A store or bakery account shops with the same password: it only adds a mobile number. */
function StartShopping({ onDone }: { onDone: () => void }) {
  const { reloadMe, signOut } = useSession();
  const [phone, setPhone] = useState(rememberedPhone);
  const act = useAction();
  const start = () =>
    act.run(async () => {
      await api.post('/client/me/start-shopping', { phone });
      rememberPhone('');
      if (await reloadMe()) onDone();
    });
  return (
    <>
      <H2>{t('Start shopping with this account')}</H2>
      <Txt>
        {t(
          'This is your store or bakery account. Add your mobile number to shop in Haydar stores with the same email and password. Nothing changes in your store.',
        )}
      </Txt>
      <Field
        label={t('Mobile number')}
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        autoComplete="tel"
        placeholder="010-1234-5678"
        error={act.fields.phone?.[0]}
        testID="start-phone"
      />
      <ErrorNote error={act.error} />
      <Btn
        label={t('Start shopping')}
        busy={act.busy}
        disabled={!phone.trim()}
        onPress={() => void start()}
      />
      <Btn kind="ghost" label={t('Sign out')} onPress={() => void signOut()} />
    </>
  );
}
