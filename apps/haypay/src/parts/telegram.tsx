import { useEffect, useRef, useState } from 'react';
import { Linking } from 'react-native';
import { api } from '../lib/api';
import { onAwake } from '../lib/awake';
import { t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';
import { Btn, Card, ErrorNote, H2, Muted, Pill, Row, Txt } from '../ui/kit';

interface Status {
  available: boolean;
  connected: boolean;
  username?: string | null;
  botUsername?: string | null;
}

/** Store notices in Telegram too. The phone opens Telegram; coming back shows it connected. */
export function TelegramCard() {
  const st = useLoad<Status>('/me/telegram/store');
  const act = useAction();
  const [waiting, setWaiting] = useState(false);
  const reload = useRef(st.reload);
  reload.current = st.reload;
  useEffect(() => onAwake(() => void reload.current()), []);
  const d = st.data;
  useEffect(() => {
    if (d?.connected) setWaiting(false);
  }, [d?.connected]);
  if (!d?.available) return null;
  const connect = () =>
    act.run(async () => {
      const { url } = await api.post<{ url: string }>('/me/telegram/store/link');
      await Linking.openURL(url);
      setWaiting(true);
    });
  const disconnect = () =>
    act.run(async () => {
      await api.del('/me/telegram/store');
      await st.reload();
    });
  return (
    <Card testID="telegram">
      <H2>{t('Telegram')}</H2>
      <ErrorNote error={act.error} />
      {d.connected ? (
        <Row between>
          <Pill kind="ok" label={`${t('Connected')}${d.username ? ` @${d.username}` : ''}`} />
          <Btn
            small
            kind="ghost"
            label={t('Disconnect')}
            busy={act.busy}
            onPress={() => void disconnect()}
          />
        </Row>
      ) : (
        <>
          <Txt>
            {t(
              'Get a message when your transfer is approved, the store replies, or you get points.',
            )}
          </Txt>
          <Btn label={t('Connect Telegram')} busy={act.busy} onPress={() => void connect()} />
          <Muted>
            {t('Telegram opens @{bot}. Press Start there and come back.', {
              bot: d.botUsername ?? '',
            })}
          </Muted>
          {waiting ? (
            <Btn kind="ghost" label={t('Check again')} onPress={() => void st.reload()} />
          ) : null}
        </>
      )}
    </Card>
  );
}
