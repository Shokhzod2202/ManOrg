import { useState } from 'react';
import {
  api,
  Btn,
  Card,
  ErrorNote,
  good,
  Loaded,
  Muted,
  Pill,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
} from '@manorg/app-native';
import type { Schemas } from '@manorg/contracts';
import { dayText, seoulDate } from '../../lib/days';
import { repeatText, ruleEnded } from '../../shared';
import { ConfirmSheet } from '../confirm-sheet';

type Rule = Schemas['RecurringTask'];

/** Rules that make a task on each due day; admins change, pause or end them. */
export function RepeatingTasks({ onEdit }: { onEdit: (r: Rule) => void }) {
  const rules = useLoad<{ items: Rule[] }>('/recurring-tasks');
  const act = useAction();
  const [ending, setEnding] = useState<Rule | null>(null);
  const today = seoulDate();
  const change = (r: Rule, body: Partial<Pick<Rule, 'active' | 'endDate'>>) =>
    act.run(async () => {
      await api.patch(`/recurring-tasks/${r.id}`, body, { ifMatch: r.version });
      good();
      setEnding(null);
      await rules.reload();
    });
  return (
    <Loaded
      state={rules}
      isEmpty={(d) => !d.items.length}
      empty={t(
        'No repeating tasks. Choose “Repeat” on a new task to make one every day, week or month.',
      )}
    >
      {(d) => (
        <>
          {ending ? null : <ErrorNote error={act.error} />}
          {d.items.map((r) => {
            const ended = ruleEnded(r, today);
            return (
              <Card key={r.id} testID="rule">
                <Row between style={{ alignItems: 'flex-start' }}>
                  <Txt w={700} size={16} style={{ flex: 1 }}>
                    {r.title}
                  </Txt>
                  <Pill
                    kind={r.active && !ended ? 'ok' : 'grey'}
                    label={ended ? t('Ended') : r.active ? t('On') : t('Paused')}
                  />
                </Row>
                <Txt w={600} size={14}>
                  {repeatText(r, t)}
                </Txt>
                <Muted>
                  {[
                    r.forAll
                      ? t('for everyone')
                      : t('for {name}', {
                          name: r.assignees.map((p) => p.name).join(', ') || t('nobody'),
                        }),
                    `${t('from {date}', { date: dayText(r.startDate) })}${
                      r.endDate ? ` ${t('to {date}', { date: dayText(r.endDate) })}` : ''
                    }`,
                    r.lastMade
                      ? `${t('last made {date}', { date: dayText(r.lastMade.date) })} (${
                          r.lastMade.status === 'done' ? t('done') : t('open')
                        })`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Muted>
                {ended ? null : (
                  <Row gap={8} wrap>
                    <Btn small kind="ghost" label={t('Edit')} onPress={() => onEdit(r)} />
                    <Btn
                      small
                      kind="ghost"
                      label={r.active ? t('Pause') : t('Resume')}
                      disabled={act.busy}
                      onPress={() => void change(r, { active: !r.active })}
                      testID="rule-pause"
                    />
                    <Btn
                      small
                      kind="ghost"
                      label={t('End after today')}
                      onPress={() => setEnding(r)}
                      testID="rule-end"
                    />
                  </Row>
                )}
              </Card>
            );
          })}
          <ConfirmSheet
            open={ending !== null}
            danger
            title={t('End after today')}
            text={ending?.title ?? ''}
            ok={t('End after today')}
            busy={act.busy}
            error={act.error}
            onConfirm={() => ending && void change(ending, { endDate: today })}
            onCancel={() => setEnding(null)}
          />
        </>
      )}
    </Loaded>
  );
}
