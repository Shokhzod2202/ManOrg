import { View } from 'react-native';
import { Btn, C, Card, H2, LinkBtn, Muted, Pill, Row, t, Txt, useLoad } from '@manorg/app-native';
import { useAgain } from '../../lib/again';
import { dayText, seoulDate } from '../../lib/days';
import { useOpen } from '../../lib/open';
import { pinnedTasks } from '../../shared';

/** At most this many, so the output boxes stay near the top. */
const SHOWN = 3;

/** The person's tasks due today or missed stay on top of Output until they are done. */
export function PinnedTasks() {
  const go = useOpen();
  const tasks = useLoad<{ items: { id: string; title: string; dueDate: string | null }[] }>(
    '/tasks?status=open&type=general',
  );
  useAgain(tasks.reload);
  const day = seoulDate();
  const { mine, late } = pinnedTasks(tasks.data?.items ?? [], day);
  if (!mine.length) return null;
  return (
    <Card testID="pinned-tasks" style={late ? { borderWidth: 2, borderColor: C.red } : undefined}>
      <Row between wrap>
        <H2>{t('Your tasks')}</H2>
        <Pill
          kind={late ? 'bad' : 'warn'}
          label={
            late ? t('{n} not done in time', { n: late }) : t('{n} to do today', { n: mine.length })
          }
        />
      </Row>
      {mine.slice(0, SHOWN).map((x) => {
        const overdue = Boolean(x.dueDate && x.dueDate < day);
        return (
          <Row key={x.id} between>
            <View style={{ flex: 1 }}>
              <Txt w={700}>{x.title}</Txt>
              <Muted color={overdue ? C.red : C.muted}>
                {overdue
                  ? t('Not done · was due {date}', { date: dayText(x.dueDate!) })
                  : x.dueDate
                    ? t('Due today')
                    : t('No due date')}
              </Muted>
            </View>
            <Btn small label={t('Do it')} onPress={() => go(`/app/tasks#task-${x.id}`)} />
          </Row>
        );
      })}
      {mine.length > SHOWN ? (
        <LinkBtn
          label={t('{n} more tasks · see all', { n: mine.length - SHOWN })}
          onPress={() => go('/app/tasks')}
        />
      ) : null}
    </Card>
  );
}
