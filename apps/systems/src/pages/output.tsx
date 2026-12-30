import { useRef, useState } from 'react';
import { RefreshControl, type ScrollViewInstance } from 'react-native';
import { Page, t } from '@manorg/app-native';
import { useSession } from '../lib/session';
import { MyOutput } from '../parts/making/my-output';
import { OutputDays } from '../parts/making/output-days';
import type { PageProps } from './props';

/** An employee's Output: what they made today, alone and in teams. */
export function Output(props: PageProps) {
  const { me } = useSession();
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
