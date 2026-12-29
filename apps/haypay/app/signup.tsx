import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { ApiError } from '../src/lib/api';
import { PRIVACY_URL } from '../src/lib/config';
import { t } from '../src/lib/i18n';
import { rememberPhone } from '../src/lib/phone-hint';
import { useSession } from '../src/lib/session';
import { useAction } from '../src/lib/use-load';
import { AuthFrame, safeNext } from '../src/parts/auth-frame';
import { Btn, ErrorNote, Field, H1, LinkBtn, Muted, Notice, Row, Txt } from '../src/ui/kit';
import { C } from '../src/ui/theme';

export default function SignUp() {
  const { next } = useLocalSearchParams<{ next?: string }>();
  const router = useRouter();
  const { signUp } = useSession();
  const [f, setF] = useState({ name: '', phone: '', email: '', password: '' });
  const [taken, setTaken] = useState(false);
  const act = useAction();
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const submit = () =>
    act.run(async () => {
      setTaken(false);
      try {
        await signUp(f);
        router.dismissTo(safeNext(next) as Href);
      } catch (e) {
        if (e instanceof ApiError && e.code === 'EMAIL_TAKEN') {
          rememberPhone(f.phone);
          setTaken(true);
          return;
        }
        throw e;
      }
    });
  const toSignIn = (email?: string) =>
    router.replace({
      pathname: '/signin',
      params: { ...(next ? { next } : {}), ...(email ? { email } : {}) },
    });
  return (
    <AuthFrame>
      <H1>{t('Create your account')}</H1>
      <Muted>
        {t('Scan what you buy, pay by transfer or coupon, and show the pass at the door.')}
      </Muted>
      <Field
        label={t('Name')}
        value={f.name}
        onChangeText={set('name')}
        autoComplete="name"
        error={act.fields.name?.[0]}
        testID="sign-up-name"
      />
      <Field
        label={t('Mobile number')}
        value={f.phone}
        onChangeText={set('phone')}
        keyboardType="phone-pad"
        autoComplete="tel"
        placeholder="010-1234-5678"
        error={act.fields.phone?.[0]}
        testID="sign-up-phone"
      />
      <Field
        label={t('Email (optional)')}
        value={f.email}
        onChangeText={set('email')}
        keyboardType="email-address"
        autoComplete="email"
        autoCapitalize="none"
        autoCorrect={false}
        hint={t('You sign in with your mobile number. Add an email to reset a forgotten password.')}
        error={act.fields.email?.[0]}
        testID="sign-up-email"
      />
      <Field
        label={t('Password')}
        value={f.password}
        onChangeText={set('password')}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        hint={t('At least 8 characters.')}
        error={act.fields.password?.[0]}
        testID="sign-up-password"
      />
      <ErrorNote error={act.error} />
      {taken ? (
        <Notice testID="email-taken">
          <Txt size={14} color={C.goldInk}>
            {t(
              'This email already has a HAYDAR account (a store or bakery account). Sign in with its password to start shopping with it.',
            )}
          </Txt>
          <LinkBtn
            label={t('Sign in with this account')}
            onPress={() => toSignIn(f.email.trim())}
          />
        </Notice>
      ) : null}
      <Btn
        label={t('Create account')}
        busy={act.busy}
        disabled={!f.name.trim() || !f.phone.trim() || f.password.length < 8}
        onPress={() => void submit()}
        testID="sign-up"
      />
      <Row wrap style={{ justifyContent: 'center' }}>
        <Muted>{t('Already have an account?')}</Muted>
        <LinkBtn label={t('Sign in')} onPress={() => toSignIn()} />
      </Row>
      <Row style={{ justifyContent: 'center' }}>
        <LinkBtn
          label={t('Privacy policy')}
          onPress={() => void WebBrowser.openBrowserAsync(PRIVACY_URL).catch(() => undefined)}
        />
      </Row>
    </AuthFrame>
  );
}
