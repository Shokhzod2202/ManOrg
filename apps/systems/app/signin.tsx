import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ApiError,
  Btn,
  ErrorNote,
  Field,
  H1,
  LinkBtn,
  Muted,
  Row,
  t,
  useAction,
} from '@manorg/app-native';
import { useSession } from '../src/lib/session';
import { AuthFrame } from '../src/parts/auth-frame';
import { ForgetWebsite } from '../src/parts/office-view';

export default function SignIn() {
  const router = useRouter();
  const { me, signIn } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const act = useAction();
  const submit = () =>
    act.run(async () => {
      try {
        await signIn(email, password);
      } catch (e) {
        // One answer for a wrong email or a wrong password.
        if (e instanceof ApiError && e.status === 401)
          throw new ApiError(401, e.code, t('The email or password is incorrect.'));
        throw e;
      }
    });
  // Signed in: the start decides where to go (an opened link, Today, or making an organization).
  if (me) return <Redirect href="/" />;
  return (
    <AuthFrame>
      <H1>{t('Sign in')}</H1>
      <Muted>{t('For stores, distributors and producers, and the people who work there.')}</Muted>
      <Field
        label={t('Email')}
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoComplete="username"
        textContentType="username"
        autoCapitalize="none"
        autoCorrect={false}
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
        disabled={!email.trim() || !password}
        onPress={() => void submit()}
        testID="sign-in"
      />
      <ForgetWebsite />
      <Row between wrap>
        <LinkBtn label={t('Forgot password?')} onPress={() => router.push('/forgot')} />
        <LinkBtn label={t('Create an account')} onPress={() => router.push('/signup')} />
      </Row>
    </AuthFrame>
  );
}
