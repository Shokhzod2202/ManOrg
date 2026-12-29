import { type Href, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { event } from '../lib/event';
import { t } from '../lib/i18n';
import { savedJoin } from '../lib/store-choice';
import { Btn, Card, H2, Muted, Txt } from '../ui/kit';
import { Sheet } from '../ui/sheet';

/** Tapping something that needs an account asks to sign in; nothing pops up on arrival. */
export const askToSignIn = event();

/**
 * Create an account and Sign in. A guest who came by a store's link goes back through it, so the
 * new account joins that store with one tap.
 */
export function AuthButtons({ next, onGo }: { next?: string; onGo?: () => void }) {
  const router = useRouter();
  const join = savedJoin();
  const to = join ? `/join/${join.storeId}/${join.token}${join.fromQr ? '?src=qr' : ''}` : next;
  const go = (path: '/signup' | '/signin') => {
    onGo?.();
    router.push({ pathname: path, params: to ? { next: to } : {} } as Href);
  };
  return (
    <>
      <Btn label={t('Create an account')} onPress={() => go('/signup')} testID="guest-sign-up" />
      <Btn kind="ghost" label={t('Sign in')} onPress={() => go('/signin')} testID="guest-sign-in" />
    </>
  );
}

export function SignInSheet() {
  const [open, setOpen] = useState(false);
  useEffect(() => askToSignIn.on(() => setOpen(true)), []);
  const close = () => setOpen(false);
  return (
    <Sheet open={open} onClose={close} testID="sign-in-sheet">
      <H2>{t('Sign in or create an account to use this')}</H2>
      <Muted>{t('Looking around and checking prices work without an account.')}</Muted>
      <AuthButtons onGo={close} />
      <Btn kind="ghost" label={t('Not now')} onPress={close} />
    </Sheet>
  );
}

/** A screen that needs an account, opened by a guest from a link. */
export function GuestLocked({ next }: { next?: string }) {
  return (
    <Card testID="guest-locked">
      <H2>{t('Sign in or create an account to use this')}</H2>
      <Txt>{t('Looking around and checking prices work without an account.')}</Txt>
      <AuthButtons next={next} />
    </Card>
  );
}
