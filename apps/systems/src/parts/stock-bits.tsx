import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { C, Card, Icon, Muted, Pill, t, Txt } from '@manorg/app-native';
import { dayText } from '../lib/days';
import type { Lot } from '../lib/stock';

export function HalalPill({ status }: { status: string }) {
  if (status === 'halal') return <Pill kind="ok" label={t('Halal')} />;
  if (status === 'not_halal') return <Pill kind="bad" label={t('Not halal')} />;
  return <Pill label={t('Halal unknown')} />;
}
/** A sale took more than was on the shelf, until a count is saved. */
export const NeedsCount = () => <Pill kind="warn" label={t('Needs count')} />;

/** The batches of an item, closed until opened, so the buttons stay above a long list. */
export function Batches({ lots }: { lots: Lot[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Card style={{ paddingVertical: 4 }}>
      <Pressable
        testID="scan-history"
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}
        style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center' }}
      >
        <Txt w={600} style={{ flex: 1 }}>
          {t('History ({n})', { n: lots.length })}
        </Txt>
        <Icon name={open ? 'down' : 'right'} size={18} color={C.muted} />
      </Pressable>
      {open
        ? lots.map((l) => (
            <View
              key={l.id}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                paddingVertical: 8,
                borderTopWidth: 1,
                borderTopColor: C.line,
              }}
            >
              <View style={{ flex: 1 }}>
                <Txt w={600}>{l.location.name}</Txt>
                <Muted>
                  {l.expiresOn
                    ? t('Expires {expiresOn}', { expiresOn: dayText(l.expiresOn) })
                    : t('No expiry date')}
                </Muted>
              </View>
              <Txt w={800}>{l.quantity}</Txt>
            </View>
          ))
        : null}
    </Card>
  );
}
