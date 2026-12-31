import { RefreshControl, View } from 'react-native';
import { useState } from 'react';
import {
  Card,
  Empty,
  H1,
  H2,
  LinkBtn,
  ListRow,
  Loaded,
  Muted,
  Page,
  Row,
  t,
  Txt,
  useLoad,
} from '@manorg/app-native';
import { dayText, seoulDate } from '../lib/days';
import { runsIt, worksShifts } from '../lib/menu';
import { useOpen } from '../lib/open';
import { useOrg, useSession } from '../lib/session';
import { Inbox } from '../parts/inbox';
import { PunchCard } from '../parts/punch-card';
import { PushOffer } from '../parts/push-offer';
import { SellerOrders } from '../parts/selling/orders';
import { ChangesToDecide } from '../parts/selling/changes';
import { CorrectionsWaiting } from '../parts/invoices/corrections';
import type { PageProps } from './props';

/** What waits for an answer first, then the person's own shift and tasks. */
export function Today({ bottom }: PageProps) {
  const org = useOrg();
  const { me } = useSession();
  // Pulled down: every card reads its list again.
  const [round, setRound] = useState(0);
  return (
    <Page
      bottom={bottom}
      testID="today"
      refresh={<RefreshControl refreshing={false} onRefresh={() => setRound((n) => n + 1)} />}
    >
      <View>
        <H1>
          {org.role === 'admin'
            ? t('Today')
            : t('Hi, {name}', { name: me?.name.split(' ')[0] ?? '' })}
        </H1>
        <Muted>{dayText(seoulDate())}</Muted>
      </View>
      <View key={round} style={{ gap: 12 }}>
        <Inbox />
        {worksShifts(org) ? <PunchCard /> : null}
        <PushOffer />
        {org.organization.type === 'distributor' && org.role === 'admin' ? <SellerWork /> : null}
        <MyTasks everyone={runsIt(org)} />
      </View>
    </Page>
  );
}

/** A distributor's Today: what stores asked, then the orders. */
function SellerWork() {
  const [version, setVersion] = useState(0);
  const changed = () => setVersion((n) => n + 1);
  return (
    <>
      <CorrectionsWaiting onChanged={changed} />
      <ChangesToDecide onChanged={changed} />
      <SellerOrders key={version} onToday />
    </>
  );
}

interface TaskRow {
  id: string;
  title: string;
  dueDate: string | null;
}

/** The open tasks, soonest first; a tap opens Tasks, where the camera is. */
function MyTasks({ everyone }: { everyone: boolean }) {
  const open = useOpen();
  const tasks = useLoad<{ items: TaskRow[] }>('/tasks?status=open&type=general');
  return (
    <Card style={{ paddingHorizontal: 0, paddingBottom: 6 }}>
      <Row between style={{ paddingHorizontal: 16 }}>
        <H2>{everyone ? t('Tasks') : t('My tasks')}</H2>
        <LinkBtn label={t('All tasks')} onPress={() => open('/app/tasks')} />
      </Row>
      <Loaded state={tasks}>
        {(d) =>
          d.items.length ? (
            <>
              {d.items.slice(0, 5).map((x) => (
                <ListRow key={x.id} onPress={() => open('/app/tasks')}>
                  <Txt w={600} style={{ flex: 1 }} numberOfLines={2}>
                    {x.title}
                  </Txt>
                  {x.dueDate ? <Muted>{dayText(x.dueDate.slice(0, 10))}</Muted> : null}
                </ListRow>
              ))}
            </>
          ) : (
            <Empty>{t('No open tasks. Well done.')}</Empty>
          )
        }
      </Loaded>
    </Card>
  );
}
