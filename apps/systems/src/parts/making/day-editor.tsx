import { useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  Card,
  Empty,
  ErrorNote,
  good,
  H2,
  LinkBtn,
  Loaded,
  Muted,
  Notice,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
} from '@manorg/app-native';
import type { Schemas } from '@manorg/contracts';
import { dayText } from '../../lib/days';
import { useSession } from '../../lib/session';
import { hoursText } from '../../lib/shift-text';
import {
  type Boxes,
  dayForm,
  oneDecimal,
  outputToSave,
  savedTotals,
  sortProducts,
} from '../../shared';
import { DayNav } from '../checkout/bits';
import { Chips } from '../chips';
import { NumberBox } from '../number-box';

/**
 * An admin logs one person's output for a past day, or corrects what is saved. Saving replaces
 * the day's numbers, so the boxes open only on what the server has now, and saving needs a
 * connection. Changed numbers show the admin's name afterwards.
 */
export function DayEditor({
  employeeId,
  name,
  date,
  onDate,
  onClose,
  onOpenPerson,
}: {
  employeeId: string;
  name: string;
  date: string;
  onDate: (d: string) => void;
  onClose: (saved?: boolean) => void;
  onOpenPerson: (id: string, date: string) => void;
}) {
  const { me } = useSession();
  const products = useLoad<{ items: Schemas['Product'][] }>(`/employees/${employeeId}/products`);
  const teams = useLoad<{ items: Schemas['Team'][] }>(`/teams?employee_id=${employeeId}`);
  const history = useLoad<Schemas['OutputHistory']>(
    `/output?employee_id=${employeeId}&from=${date}&to=${date}`,
  );
  const [mode, setMode] = useState('personal');
  const [boxes, setBoxes] = useState<Boxes | null>(null);
  const [cleaning, setCleaning] = useState(0);
  const act = useAction();
  const day = history.data?.days.find((d) => d.date === date);
  if (!boxes && history.data && history.savedAt === null) {
    setBoxes(savedTotals(day, employeeId));
    setCleaning(day?.cleaningMinutes ?? 0);
  }
  const form = dayForm(
    day,
    sortProducts(products.data?.items ?? [], me?.preferences?.productSort ?? 'custom', (p) => ({
      name: p.name,
      sortOrder: p.sortOrder,
      typeName: p.type?.name ?? null,
    })),
    teams.data?.items ?? [],
    employeeId,
  );
  const team = form.teams.find((x) => x.id === mode);
  const current = boxes?.[mode] ?? {};
  const save = () =>
    act.run(async () => {
      const { lines } = outputToSave({
        boxes: boxes!,
        cleaning,
        correcting: true,
        day,
        teams: teams.data?.items ?? [],
        meId: employeeId,
      });
      await api.put(`/output/${date}?employee_id=${employeeId}`, {
        lines,
        cleaningMinutes: cleaning,
      });
      good();
      onClose(true);
    });
  return (
    <>
      <LinkBtn label={t('Back')} onPress={() => onClose()} />
      <DayNav day={date} onDay={onDate} />
      <Card>
        <H2>{t('Output of {name}', { name })}</H2>
        {history.data ? (
          <Muted>
            {day && (day.personal.length || day.team.length)
              ? t(
                  'Correcting the saved numbers for {date}. Saving replaces them, and the numbers you change show your name.',
                  { date: dayText(date) },
                )
              : t('Nothing is logged for {date} yet. What you save shows your name.', {
                  date: dayText(date),
                })}
          </Muted>
        ) : null}
      </Card>
      {history.data && history.savedAt ? (
        <Notice>{t('Correcting a day needs a connection.')}</Notice>
      ) : null}
      <Loaded state={history}>
        {() =>
          boxes ? (
            <>
              {form.teams.length ? (
                <Chips
                  slide
                  items={[
                    { id: 'personal', label: t('Alone') },
                    ...form.teams.map((x) => ({
                      id: x.id,
                      label: t('Team {name}', { name: x.name }),
                    })),
                  ]}
                  on={[mode]}
                  onPress={setMode}
                />
              ) : null}
              {team ? (
                <Muted>
                  {t('Team numbers are counted once and shared equally: {names}.', {
                    names: team.members.join(', '),
                  })}
                </Muted>
              ) : null}
              <Card testID="day-editor">
                {products.data && !form.products.length ? (
                  <Empty>{t('No products are assigned to {name} yet.', { name })}</Empty>
                ) : null}
                {form.products.map((p) => {
                  const by = form.enteredBy(mode, p.id);
                  return (
                    <Row key={p.id} between>
                      <View style={{ flex: 1 }}>
                        <Txt w={600}>{p.name}</Txt>
                        {by ? <Muted>{t('by {name}', { name: by.name })}</Muted> : null}
                      </View>
                      <NumberBox
                        label={t('{name} made', { name: p.name })}
                        value={current[p.id] ?? 0}
                        onChange={(n) => setBoxes({ ...boxes, [mode]: { ...current, [p.id]: n } })}
                        testID="output-box"
                      />
                    </Row>
                  );
                })}
                <Row between>
                  <View style={{ flex: 1 }}>
                    <Txt w={600}>{t('Cleaning')}</Txt>
                    <Muted>{t('minutes')}</Muted>
                  </View>
                  <NumberBox
                    label={t('Cleaning minutes')}
                    value={cleaning}
                    max={1440}
                    onChange={setCleaning}
                    testID="output-cleaning"
                  />
                </Row>
                <ErrorNote error={act.error ?? products.error ?? teams.error} />
                <Btn
                  label={t('Save output')}
                  busy={act.busy}
                  disabled={!products.data || !teams.data}
                  onPress={() => void save()}
                  style={{ minHeight: 56 }}
                  testID="admin-save-output"
                />
              </Card>
              {form.fromTeammates.length ? (
                <Card testID="from-teammates">
                  <H2>{t('Logged with {name} by teammates', { name })}</H2>
                  {form.fromTeammates.map((l) => (
                    <View key={`${l.team.id}${l.productId}`} style={{ gap: 2 }}>
                      <Txt w={600}>{`${l.name} · ${l.quantity}`}</Txt>
                      <LinkBtn
                        label={t('Correct on {name}’s day', { name: l.by })}
                        onPress={() => onOpenPerson(l.loggedBy, date)}
                      />
                    </View>
                  ))}
                </Card>
              ) : null}
            </>
          ) : null
        }
      </Loaded>
      {day ? (
        <Muted center>
          {t('Saved now: {items} items, expected {expected}, cleaning {n} min.', {
            items: oneDecimal(day.creditedQuantity),
            expected: hoursText(Math.round(day.expectedMinutes)),
            n: day.cleaningMinutes,
          })}
        </Muted>
      ) : null}
    </>
  );
}
