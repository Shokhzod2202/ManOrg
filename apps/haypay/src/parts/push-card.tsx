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
import { useSession } from '../lib/session';

const LATER = 'push.later';
const SNOOZE_MS = 7 * 86_400_000;

/**
 * Our own question before the phone's, at the moment it helps: right after "I have sent it". Not
 * now hides it for a week; the phone itself is asked only after a yes.
 */
export function PushOffer() {
  const { me } = useSession();
  const [state, setState] = usePushState();
  const [hidden, setHidden] = useState(() => Date.now() - Number(db.get(LATER) ?? 0) < SNOOZE_MS);
  if (!me || state !== 'ask' || hidden) return null;
  return (
    <Card testID="push-offer" style={{ backgroundColor: C.goldSoft, borderColor: '#f0dcb4' }}>
      <Row>
        <Icon name="bell" color={C.goldInk} />
        <Txt w={700} style={{ flex: 1 }}>
          {t('Get a message when it is approved?')}
        </Txt>
      </Row>
      <Muted color={C.goldInk}>
        {t('Then you can put the phone away. Only about your own shopping, never ads.')}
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
