import { useState } from 'react';
import {
  askForPush,
  Btn,
  C,
  Card,
  db,
  Icon,
  Muted,
  Row,
  t,
  Txt,
  usePushState,
} from '@manorg/app-native';

const LATER = 'push.later';
const SNOOZE_MS = 7 * 86_400_000;

/** Our own question on Today before the phone's. "Not now" hides it for a week. */
export function PushOffer() {
  const [state, setState] = usePushState();
  const [hidden, setHidden] = useState(() => Date.now() - Number(db.get(LATER) ?? 0) < SNOOZE_MS);
  if (state !== 'ask' || hidden) return null;
  return (
    <Card testID="push-offer">
      <Row>
        <Icon name="bell" color={C.main} />
        <Txt w={700} style={{ flex: 1 }}>
          {t('Get work messages on this phone?')}
        </Txt>
      </Row>
      <Muted>
        {t('New orders, tasks and approvals that wait for you. Choose which ones in All settings.')}
      </Muted>
      <Row>
        <Btn
          small
          style={{ flex: 1 }}
          label={t('Yes, tell me')}
          onPress={() => void askForPush().then(setState)}
        />
        <Btn
          small
          kind="ghost"
          label={t('Not now')}
          onPress={() => {
            db.set(LATER, String(Date.now()));
            setHidden(true);
          }}
        />
      </Row>
    </Card>
  );
}
