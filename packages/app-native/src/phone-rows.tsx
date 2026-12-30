import { useEffect, useState } from 'react';
import { Linking, Switch, View } from 'react-native';
import { onAwake } from './awake';
import { t } from './i18n';
import { Btn, Muted, Row, Txt } from './kit';
import { canLock, lockOn, setLock, unlock } from './lock';
import { askForPush, pushState, type PushState } from './push';
import { app } from './setup';
import { C } from './theme';

export function usePushState() {
  const [state, setState] = useState<PushState | null>(null);
  useEffect(() => {
    const look = () => void pushState().then(setState);
    look();
    return onAwake(look);
  }, []);
  return [state, setState] as const;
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

/** Asks for the face, finger or phone code when the app opens after a while. */
export function LockRow() {
  const [on, setOn] = useState(lockOn);
  const [can, setCan] = useState<boolean | null>(null);
  useEffect(() => void canLock().then(setCan), []);
  if (can === null || (!can && !on)) return null;
  // Turning it on or off asks the phone first, so nobody else changes it.
  const change = (next: boolean) =>
    void unlock().then((ok) => {
      if (!ok) return;
      setLock(next);
      setOn(next);
    });
  return (
    <Row between>
      <View style={{ flex: 1 }}>
        <Txt w={600}>{t('Lock {app}', { app: app().name })}</Txt>
        <Muted>{t('Opens with your face, finger or phone code after 5 minutes away.')}</Muted>
      </View>
      <Switch
        value={on}
        onValueChange={change}
        accessibilityLabel={t('Lock {app}', { app: app().name })}
        trackColor={{ true: C.main }}
      />
    </Row>
  );
}
