import { useRef, useState } from 'react';
import { RefreshControl, type ScrollViewInstance } from 'react-native';
import { Page, t } from '@manorg/app-native';
import { useOrg, useSession } from '../lib/session';
import { AdminOutput } from '../parts/making/admin-output';
import { MyOutput } from '../parts/making/my-output';
import { OutputDays } from '../parts/making/output-days';
import type { PageProps } from './props';

/** Output: an employee logs what they made; an admin reads and corrects everyone's. */
export function Output(props: PageProps) {
  const { me } = useSession();
  const org = useOrg();
  if (org.role === 'admin') return <AdminOutput {...props} />;
  return me ? <MyOutput {...props} meId={me.id} /> : null;
}

/** An employee's own output, day by day, back through the months. */
export function OutputHistory({ bottom }: PageProps) {
  const { me } = useSession();
  const [round, setRound] = useState(0);
  const scroll = useRef<ScrollViewInstance>(null);
  return (
    <Page
      bottom={bottom}
      testID="output-history"
      scrollRef={scroll}
      refresh={<RefreshControl refreshing={false} onRefresh={() => setRound((n) => n + 1)} />}
    >
      {me ? (
        <OutputDays
          key={round}
          employeeId={me.id}
          title={t('My output')}
          onTop={() => scroll.current?.scrollTo({ y: 0 })}
        />
      ) : null}
    </Page>
  );
}
