import { Redirect } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Btn, ErrorNote, Field, H1, LinkBtn, Muted, t, useAction } from '@manorg/app-native';
import { PRIVACY_URL } from '../src/lib/config';
import { useSession } from '../src/lib/session';
import { AuthFrame } from '../src/parts/auth-frame';

/** The account first; the organization (new or existing) is the next screen. */
export default function SignUp() {
  const { me, signUp } = useSession();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const act = useAction();
  if (me) return <Redirect href="/start" />;
  return (
    <AuthFrame back>
      <H1>{t('Create your account')}</H1>
      <Field
        label={t('Your name')}
        value={name}
        onChangeText={setName}
        autoComplete="name"
        maxLength={80}
        error={act.fields.name?.[0]}
      />
      <Field
        label={t('Email')}
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoComplete="email"
        autoCapitalize="none"
        autoCorrect={false}
        error={act.fields.email?.[0]}
      />
      <Field
        label={t('Password')}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        hint={t('At least 8 characters.')}
        error={act.fields.password?.[0]}
      />
      <ErrorNote error={act.error} />
      <Btn
        label={t('Create account')}
        busy={act.busy}
        disabled={!name.trim() || !email.includes('@') || password.length < 8}
        onPress={() => void act.run(() => signUp(name, email, password))}
        testID="signup-submit"
      />
      <Muted>{t('Next you create your organization, or ask to join the one you work for.')}</Muted>
      <LinkBtn
        label={t('Privacy policy')}
        onPress={() => void WebBrowser.openBrowserAsync(PRIVACY_URL).catch(() => undefined)}
      />
    </AuthFrame>
  );
}
