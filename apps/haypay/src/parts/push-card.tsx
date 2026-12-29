import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import {
  askForPush,
  Btn,
  C,
  Card,
  db,
  Icon,
  Muted,
  onAwake,
  pushState,
  type PushState,
  Row,
  t,
  Txt,
} from '@manorg/app-native';
import { useSession } from '../lib/session';

const LATER = 'push.later';
const SNOOZE_MS = 7 * 86_400_000;

function usePushState() {
  const [state, setState] = useState<PushState | null>(null);
  useEffect(() => {
    const look = () => void pushState().then(setState);
    look();
    return onAwake(look);
  }, []);
  return [state, setState] as const;
}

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

/** Settings: on, or how to turn it on. */
export function PushRow() {
  const [state, setState] = usePushState();
  return (
    <Row between>
      <Txt w={600} style={{ flex: 1 }}>
        {t('Messages on this phone')}
      </Txt>
      {state === 'on' ? (
        <Txt w={700} color={C.ok}>
          {t('On')}
        </Txt>
      ) : state ? (
        <Btn
          small
          kind="ghost"
          label={state === 'ask' ? t('Turn on') : t('Open phone settings')}
          onPress={() =>
            void (state === 'ask' ? askForPush().then(setState) : Linking.openSettings())
          }
        />
      ) : null}
    </Row>
  );
}
