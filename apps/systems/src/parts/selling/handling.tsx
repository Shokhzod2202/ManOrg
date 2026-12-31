import { useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  Card,
  ErrorNote,
  good,
  H2,
  LinkBtn,
  Muted,
  Row,
  t,
  useAction,
  useLoad,
} from '@manorg/app-native';
import { forJob, hasJob, type OrderPerson, personName, type SellerOrder } from '../../shared';
import { PickField, PickSheet } from '../pick-item';
import { TimeField } from '../time-field';

type Job = 'driver' | 'loader';

/** When this order comes, who drives it and who loads it. */
export function Handling({ o, onSaved }: { o: SellerOrder; onSaved: (o: SellerOrder) => void }) {
  const members = useLoad<{ items: OrderPerson[] }>('/members?status=active');
  const [time, setTime] = useState(o.expectedTime ?? '');
  const [who, setWho] = useState<Record<Job, string>>({
    driver: o.driver?.id ?? '',
    loader: o.loader?.id ?? '',
  });
  const [picking, setPicking] = useState<Job | null>(null);
  const act = useAction();
  const all = members.data?.items ?? [];
  const label = (job: Job) => (job === 'driver' ? t('Driver') : t('Loader'));
  const nobody = t('Nobody yet');
  const nameOf = (job: Job) => {
    const m = all.find((x) => x.user.id === who[job]);
    return m ? personName(m) : who[job] ? (o[job]?.name ?? '…') : nobody;
  };
  const dirty =
    time !== (o.expectedTime ?? '') ||
    who.driver !== (o.driver?.id ?? '') ||
    who.loader !== (o.loader?.id ?? '');
  const save = () =>
    act.run(async () => {
      const next = await api.patch<SellerOrder>(`/orders/${o.id}/handling`, {
        version: o.version,
        expectedTime: time || null,
        driverId: who.driver || null,
        loaderId: who.loader || null,
      });
      good();
      onSaved(next);
    });
  const usual = o.approxTime;
  return (
    <Card testID="order-handling">
      <H2>{t('Delivery')}</H2>
      <View style={{ flexDirection: 'row' }}>
        <TimeField
          label={t('Expected delivery time')}
          value={time}
          onChange={setTime}
          testID="expected-time"
        />
      </View>
      {usual && time !== usual.start ? (
        <View>
          <LinkBtn
            label={t('Usual time {start}', { start: usual.start })}
            onPress={() => setTime(usual.start)}
            testID="usual-time"
          />
          {time ? null : (
            <Muted>
              {t('Empty uses this store’s usual time, {start}–{end}.', {
                start: usual.start,
                end: usual.end,
              })}
            </Muted>
          )}
        </View>
      ) : null}
      <Row gap={10} style={{ alignItems: 'flex-start' }}>
        {(['driver', 'loader'] as const).map((job) => (
          <View key={job} style={{ flex: 1 }}>
            <PickField
              label={label(job)}
              value={nameOf(job)}
              onPress={() => setPicking(job)}
              testID={`pick-${job}`}
            />
          </View>
        ))}
      </Row>
      <Muted>{t('Mark drivers and loaders in People to see them first.')}</Muted>
      <ErrorNote error={act.error} />
      {dirty ? (
        <Btn
          label={t('Save delivery details')}
          busy={act.busy}
          onPress={() => void save()}
          testID="handling-save"
        />
      ) : null}
      <PickSheet
        open={picking !== null}
        title={picking ? label(picking) : ''}
        items={[
          { id: '', name: nobody },
          ...(picking
            ? forJob(all, picking).map((m) => ({
                id: m.user.id,
                name: `${personName(m)}${hasJob(m, picking) ? ` · ${label(picking)}` : ''}`,
              }))
            : []),
        ]}
        chosen={picking ? who[picking] : undefined}
        onPick={(p) => {
          if (picking) setWho({ ...who, [picking]: p.id });
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
      />
    </Card>
  );
}
