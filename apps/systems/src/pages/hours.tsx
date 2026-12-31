import { useState } from 'react';
import { RefreshControl } from 'react-native';
import { H1, Page, t } from '@manorg/app-native';
import { useOrg } from '../lib/session';
import { MonthHours } from '../parts/shifts/hours';
import type { PageProps } from './props';

/** Each person's worked hours by month and the advances paid; the same as in Shifts for stores. */
export function WorkHours({ bottom, inTab }: PageProps) {
  const org = useOrg();
  const [round, setRound] = useState(0);
  return (
    <Page
      bottom={bottom}
      testID="work-hours"
      refresh={<RefreshControl refreshing={false} onRefresh={() => setRound(round + 1)} />}
    >
      {inTab ? <H1>{t('Work hours')}</H1> : null}
      <MonthHours key={round} org={org} />
    </Page>
  );
}
