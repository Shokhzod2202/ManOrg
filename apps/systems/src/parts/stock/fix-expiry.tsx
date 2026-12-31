import { useState } from 'react';
import { View } from 'react-native';
import { api, Btn, ErrorNote, Row, t, Txt, useAction } from '@manorg/app-native';
import { dayText } from '../../lib/days';
import { DateField } from '../date-field';

/**
 * Puts right a batch's expiry date that was typed wrong. The date the person saw goes along, so a
 * newer fix by someone else is never overwritten. Only the date changes.
 */
export function FixExpiry({
  lotId,
  expiresOn,
  onDone,
}: {
  lotId: string;
  expiresOn: string | null;
  onDone: () => void;
}) {
  const act = useAction();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(expiresOn ?? '');
  if (!open)
    return (
      <Btn
        small
        kind="ghost"
        style={{ alignSelf: 'flex-start' }}
        label={t('Fix date')}
        testID={`fix-expiry-${lotId}`}
        onPress={() => {
          setDate(expiresOn ?? '');
          setOpen(true);
        }}
      />
    );
  const valid = date !== '' && date !== expiresOn;
  const save = async () => {
    const ok = await act.run(async () => {
      await api.put(`/market/stock/lots/${lotId}/expiry`, {
        expiresOn: date,
        was: expiresOn,
        reason: t('Wrong expiry date logged'),
      });
      return true;
    });
    if (!ok) return;
    setOpen(false);
    onDone();
  };
  return (
    <View style={{ gap: 8, width: '100%' }}>
      <DateField label={t('Right expiry date')} value={date} onChange={setDate} />
      {valid ? (
        <Txt size={14}>
          {expiresOn ? dayText(expiresOn) : t('No expiry date')} → {dayText(date)}
        </Txt>
      ) : null}
      <Row>
        <Btn
          small
          label={t('Save date')}
          disabled={!valid}
          busy={act.busy}
          onPress={() => void save()}
        />
        <Btn small kind="ghost" label={t('Cancel')} onPress={() => setOpen(false)} />
      </Row>
      <ErrorNote error={act.error} />
    </View>
  );
}
