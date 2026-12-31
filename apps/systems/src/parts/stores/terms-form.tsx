import { useState } from 'react';
import { View } from 'react-native';
import { Btn, Field, Muted, Row, t, Txt } from '@manorg/app-native';
import { parseTime } from '../../lib/date-text';
import { weekdayName } from '../../lib/shift-text';
import { type Terms, type TierOption, WEEKDAYS } from '../../shared';
import { Chips } from '../chips';
import { TimeField } from '../time-field';

export type TermsAnswer = { tierId: string | null } & Terms;

/** A store's price tier, delivery days, order cut-off and minimum order, in one place. */
export function TermsForm({
  tiers,
  tierId,
  terms,
  submit,
  busy,
  onSubmit,
}: {
  tiers: TierOption[];
  tierId: string | null;
  terms: Terms;
  submit: string;
  busy: boolean;
  onSubmit: (v: TermsAnswer) => void;
}) {
  const [tier, setTier] = useState(tierId ?? '');
  const [days, setDays] = useState(terms.deliveryWeekdays);
  const [before, setBefore] = useState(String(terms.cutoffDaysBefore));
  const [time, setTime] = useState(terms.cutoffTime);
  const [min, setMin] = useState(terms.minOrderValue ? String(terms.minOrderValue) : '');
  const beforeOk = /^\d+$/.test(before) && Number(before) <= 14;
  const ready = beforeOk && parseTime(time) !== null;
  return (
    <View style={{ gap: 14 }}>
      <View style={{ gap: 6 }}>
        <Txt w={600} size={14}>
          {t('Price tier')}
        </Txt>
        <Chips
          items={[
            { id: '', label: t('Base price') },
            ...tiers
              .filter((x) => !x.archived || x.id === tierId)
              .map((x) => ({
                id: x.id,
                label: `${x.name}${x.discountPercent ? ` ${x.discountPercent}%` : ''}`,
              })),
          ].map((x) => ({ ...x, testID: `tier-${x.id || 'base'}` }))}
          on={[tier]}
          onPress={setTier}
        />
      </View>
      <View style={{ gap: 6 }}>
        <Txt w={600} size={14}>
          {t('Delivery days (none chosen: any day)')}
        </Txt>
        <Chips
          items={WEEKDAYS.map((d) => ({
            id: String(d),
            label: weekdayName(d),
            testID: `weekday-${d}`,
          }))}
          on={days.map(String)}
          onPress={(id) => {
            const d = Number(id);
            setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort());
          }}
        />
      </View>
      <Row gap={10} style={{ alignItems: 'flex-end' }}>
        <TimeField
          label={t('Order by (time)')}
          value={time}
          onChange={setTime}
          testID="cutoff-time"
        />
        <View style={{ flex: 1 }}>
          <Field
            label={t('Days before delivery')}
            value={before}
            onChangeText={(v) => setBefore(v.replace(/\D/g, '').slice(0, 2))}
            keyboardType="number-pad"
            testID="cutoff-days"
          />
        </View>
      </Row>
      {beforeOk ? null : <Muted>{t('0 to 14 days.')}</Muted>}
      <Field
        label={t('Minimum order (₩, optional)')}
        value={min}
        onChangeText={(v) => setMin(v.replace(/\D/g, '').slice(0, 9))}
        keyboardType="number-pad"
        testID="min-order"
      />
      <Btn
        label={submit}
        busy={busy}
        disabled={!ready}
        onPress={() =>
          onSubmit({
            tierId: tier || null,
            deliveryWeekdays: days,
            cutoffDaysBefore: Number(before),
            cutoffTime: time,
            minOrderValue: Number(min) || null,
          })
        }
        testID="terms-save"
      />
    </View>
  );
}
