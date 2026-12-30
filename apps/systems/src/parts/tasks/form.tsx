import { useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  ErrorNote,
  Field,
  good,
  H2,
  Muted,
  t,
  Txt,
  useAction,
  useLoad,
} from '@manorg/app-native';
import type { Schemas } from '@manorg/contracts';
import { dayText, seoulDate } from '../../lib/days';
import { weekdayName } from '../../lib/shift-text';
import { taskDraft, type TaskDraft, taskReady, taskRequest, withRepeat } from '../../shared';
import { Chips } from '../chips';
import { DateField } from '../date-field';

type From = { task?: Schemas['Task']; rule?: Schemas['RecurringTask'] };

/**
 * A producer's task: new, or a change to an open one or to a repeating one. Tasks a repeating
 * task already made stay as they are; the next ones follow the change.
 */
export function TaskForm({
  from,
  onClose,
  onDone,
}: {
  from?: From;
  onClose: () => void;
  onDone: (text: string, repeats: boolean) => void;
}) {
  const [d, setD] = useState(() => taskDraft(seoulDate(), from));
  const members = useLoad<{ items: Schemas['Member'][] }>('/members?limit=100');
  const act = useAction();
  const people = (members.data?.items ?? []).filter(
    (m) => m.status === 'active' && m.role === 'employee',
  );
  const editing = Boolean(from?.task ?? from?.rule);
  const save = () =>
    act.run(async () => {
      const { path, body, ifMatch } = taskRequest(d, from);
      if (editing) await api.patch(path, body, { ifMatch });
      else await api.post(path, body);
      good();
      const repeats = d.repeat !== 'none';
      onDone(
        `${
          repeats ? t('Repeating task saved') : editing ? t('Task saved') : t('Task created')
        }: ${d.title.trim()}`,
        repeats,
      );
    });
  return (
    <View style={{ gap: 14 }} testID="task-form">
      <H2>{editing ? t('Edit') : t('New task')}</H2>
      <Field
        label={t('What needs doing')}
        value={d.title}
        onChangeText={(title) => setD({ ...d, title })}
        maxLength={200}
        error={act.fields.title?.[0]}
        testID="task-title"
      />
      <Field
        label={t('Details (optional)')}
        value={d.details}
        onChangeText={(details) => setD({ ...d, details })}
        maxLength={2000}
        multiline
      />
      <View style={{ gap: 6 }}>
        <Txt w={600} size={14}>
          {t('For')}
        </Txt>
        <Chips
          items={[
            { id: '', label: t('Everyone (also people who join later)'), testID: 'for-all' },
            ...people.map((m) => ({ id: m.user.id, label: m.displayName || m.user.name })),
          ]}
          on={d.forAll ? [''] : d.chosen}
          onPress={(id) =>
            setD({
              ...d,
              forAll: id ? false : !d.forAll,
              chosen: !id
                ? []
                : d.chosen.includes(id)
                  ? d.chosen.filter((x) => x !== id)
                  : [...d.chosen, id],
            })
          }
        />
        {members.data && !people.length ? (
          <Muted>
            {t('No employees yet. Choose Everyone: people who join later will see the task.')}
          </Muted>
        ) : null}
        {!d.forAll && d.chosen.length > 1 ? (
          <Muted>
            {t(
              'One task for {n} people: whoever does it takes the photo, and it is done for all.',
              { n: d.chosen.length },
            )}
          </Muted>
        ) : null}
      </View>
      <DateField
        label={d.repeat === 'none' ? t('Due') : t('Starting')}
        value={d.day}
        onChange={(day) => setD({ ...d, day })}
        testID="task-day"
      />
      {from?.task ? null : (
        <View style={{ gap: 6 }}>
          <Txt w={600} size={14}>
            {t('Repeat')}
          </Txt>
          <Chips
            items={[
              ...(from?.rule ? [] : [{ id: 'none', label: t('Does not repeat') }]),
              { id: 'daily', label: t('Every day') },
              { id: 'weekly', label: t('Every week on…'), testID: 'repeat-weekly' },
              {
                id: 'monthly',
                label: t('Every month on day {day}', { day: Number(d.day.slice(8, 10)) || 1 }),
              },
            ]}
            on={[d.repeat]}
            onPress={(r) => setD(withRepeat(d, r as TaskDraft['repeat']))}
          />
          {d.repeat === 'weekly' ? (
            <Chips
              slide
              items={[1, 2, 3, 4, 5, 6, 0].map((w) => ({ id: String(w), label: weekdayName(w) }))}
              on={d.weekdays.map(String)}
              onPress={(id) =>
                setD({
                  ...d,
                  weekdays: d.weekdays.includes(Number(id))
                    ? d.weekdays.filter((w) => w !== Number(id))
                    : [...d.weekdays, Number(id)].sort(),
                })
              }
            />
          ) : null}
          {d.repeat !== 'none' && d.day ? (
            <Muted>
              {t(
                'A new task is made on each of these days, starting {date}. Finished tasks still need a camera photo.',
                { date: dayText(d.day) },
              )}
            </Muted>
          ) : null}
        </View>
      )}
      <ErrorNote error={act.error ?? members.error} />
      <Btn
        label={
          editing ? t('Save') : d.repeat === 'none' ? t('Create task') : t('Start repeating task')
        }
        busy={act.busy}
        disabled={!taskReady(d) || (!editing && d.day < seoulDate())}
        onPress={() => void save()}
        testID="task-save"
      />
      <Btn kind="ghost" label={t('Cancel')} onPress={onClose} />
    </View>
  );
}
