import { useEffect, useState } from 'react';
import { Linking, Switch, View } from 'react-native';
import { api, C, ErrorNote, Muted, Row, t, Txt, useAction } from '@manorg/app-native';
import { type ArrivalState, arrivalState, startArrival, stopArrival } from '../lib/arrival';
import { useSession } from '../lib/session';
import { ConfirmSheet } from './confirm-sheet';

/** Settings: "You came to work. Start shift", for workplaces that use it. Off until asked for. */
export function ArrivalRow() {
  const { org, reloadMe } = useSession();
  const id = org?.organization.id ?? null;
  const [state, setState] = useState<ArrivalState>('none');
  const [asking, setAsking] = useState(false);
  const act = useAction();
  useEffect(() => {
    if (id) void arrivalState(id).then(setState);
  }, [id]);
  if (!id || state === 'none') return null;
  const keep = (on: boolean) =>
    api.patch('/me', { preferences: { arrivalPrompt: on } }, { org: null });
  const turnOn = () =>
    act.run(async () => {
      const next = await startArrival(id);
      if (next === 'on') await keep(true);
      setState(next);
      setAsking(false);
      await reloadMe();
    });
  const turnOff = () =>
    act.run(async () => {
      await stopArrival();
      setState('off');
      await keep(false);
      await reloadMe();
    });
  return (
    <Row between>
      <View style={{ flex: 1 }}>
        <Txt w={600}>{t('Remind me when I arrive')}</Txt>
        <Muted>
          {state === 'denied'
            ? t('Location is not allowed all the time. Allow it in the phone settings.')
            : t('“You came to work. Start shift”, before a planned shift.')}
        </Muted>
        <ErrorNote error={act.error} />
      </View>
      <Switch
        testID="arrival"
        value={state === 'on'}
        disabled={act.busy}
        onValueChange={(on) =>
          on ? (state === 'denied' ? void Linking.openSettings() : setAsking(true)) : void turnOff()
        }
        accessibilityLabel={t('Remind me when I arrive')}
        trackColor={{ true: C.main }}
      />
      <ConfirmSheet
        open={asking}
        title={t('Remind me when I arrive')}
        text={t(
          'HAYDAR SYSTEMS uses location in the background to notice that you came to {name}, even when the app is closed.',
          { name: org!.organization.name },
        )}
        detail={t(
          'Your location is never sent or kept, and your shift never starts by itself. The phone asks you next: choose “Always” or “Allow all the time”.',
        )}
        ok={t('Turn on')}
        no={t('Not now')}
        busy={act.busy}
        error={act.error}
        onConfirm={() => void turnOn()}
        onCancel={() => setAsking(false)}
      />
    </Row>
  );
}
