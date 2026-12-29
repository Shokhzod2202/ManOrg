import { useState } from 'react';
import { api } from '../src/lib/api';
import { t } from '../src/lib/i18n';
import { useAction } from '../src/lib/use-load';
import { AuthFrame } from '../src/parts/auth-frame';
import { Btn, ErrorNote, Field, H1, Muted, Notice } from '../src/ui/kit';

export default function Forgot() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const act = useAction();
  const submit = () =>
    act.run(async () => {
      await api.post('/auth/password-reset', { email: email.trim() });
      setSent(true);
    });
  return (
    <AuthFrame>
      <H1>{t('Forgot your password?')}</H1>
      {sent ? (
        <Notice kind="ok" testID="reset-sent">
          {t(
            'If an account uses this email, a link to choose a new password is on its way. It works for 30 minutes.',
          )}
        </Notice>
      ) : (
        <>
          <Muted>{t('Enter your email and we will send you a link.')}</Muted>
          <Field
            label={t('Email')}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <ErrorNote error={act.error} />
          <Btn
            label={t('Send the link')}
            busy={act.busy}
            disabled={!email.includes('@')}
            onPress={() => void submit()}
          />
        </>
      )}
    </AuthFrame>
  );
}
