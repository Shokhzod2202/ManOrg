import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, View } from 'react-native';
import {
  Btn,
  C,
  H2,
  Icon,
  type IconName,
  ListRow,
  Muted,
  Row,
  Sheet,
  t,
  Txt,
} from '@manorg/app-native';
import { contactsOf, type StorePage } from '../shared';
import { askToSignIn } from './guest';

/** Under the camera on Scan: the AI manager, and the store's own people (phone, Telegram, chat). */
export function StoreHelp({
  storeId,
  store,
  guest = false,
}: {
  storeId: string;
  store: StorePage['store'] | null;
  guest?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const go = (to: 'ask' | 'chat') => {
    setOpen(false);
    if (guest) askToSignIn.fire();
    else router.push(`/store/${storeId}/${to}`);
  };
  const c = store ? contactsOf(store) : null;
  const row = (
    icon: IconName,
    title: string,
    text: string | null,
    testID: string,
    onPress: () => void,
  ) => (
    <ListRow testID={testID} label={text ? `${title}, ${text}` : title} onPress={onPress}>
      <Icon name={icon} color={C.main} />
      <View style={{ flex: 1 }}>
        <Txt w={700}>{title}</Txt>
        {text ? <Muted>{text}</Muted> : null}
      </View>
      <Icon name="right" color={C.muted} />
    </ListRow>
  );
  return (
    <>
      <Row style={{ alignItems: 'stretch' }}>
        <Btn
          small
          kind="ghost"
          icon="bot"
          style={{ flex: 1 }}
          label={t('AI manager')}
          testID="ai-manager"
          onPress={() => go('ask')}
        />
        <Btn
          small
          kind="ghost"
          icon="headset"
          style={{ flex: 1 }}
          label={t('Customer support')}
          testID="customer-support"
          onPress={() => setOpen(true)}
        />
      </Row>
      <Sheet open={open} onClose={() => setOpen(false)} testID="support-sheet">
        <H2>{t('Customer support')}</H2>
        {store ? <Muted>{store.name}</Muted> : null}
        {c?.phone
          ? row(
              'phone',
              t('Call'),
              c.phone.text,
              'support-phone',
              () => void Linking.openURL(c.phone!.href),
            )
          : null}
        {c?.telegram
          ? row(
              'send',
              t('Telegram'),
              c.telegram.text,
              'support-telegram',
              () => void Linking.openURL(c.telegram!.href),
            )
          : null}
        {row('chat', t('Message in HayPay'), null, 'support-message', () => go('chat'))}
      </Sheet>
    </>
  );
}
