import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { Btn, C, Icon, type IconName, Muted, Pill, Row, t, Txt, won } from '@manorg/app-native';
import { INVOICE_RANGES } from '../../shared';
import { Stepper } from '../order/stepper';

/** One line of a list that opens in its place: what it is, the amount, and where it stands. */
export function Opening({
  icon,
  title,
  sub,
  amount,
  pills,
  open,
  first,
  onPress,
  testID,
  children,
}: {
  icon: IconName;
  title: string;
  sub: string;
  amount?: number | null;
  pills: [label: string, tone: string][];
  open: boolean;
  first: boolean;
  onPress: () => void;
  testID?: string;
  children?: ReactNode;
}) {
  return (
    <View style={first ? null : { borderTopWidth: 1, borderTopColor: C.line }}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={onPress}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          minHeight: 64,
          paddingHorizontal: 14,
          paddingVertical: 10,
          backgroundColor: pressed ? C.mainSoft : undefined,
        })}
      >
        <Icon name={icon} color={C.main} />
        <View style={{ flex: 1 }}>
          <Txt w={700}>{title}</Txt>
          <Muted>{sub}</Muted>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4, maxWidth: '42%' }}>
          {amount === null || amount === undefined ? null : <Txt w={700}>{won(amount)}</Txt>}
          {pills.map(([label, tone]) => (
            <Pill end key={label} kind={tone} label={t(label)} />
          ))}
        </View>
        <Icon name={open ? 'down' : 'right'} size={18} color={C.muted} />
      </Pressable>
      {open ? (
        <View style={{ paddingHorizontal: 14, paddingBottom: 14, gap: 12 }}>{children}</View>
      ) : null}
    </View>
  );
}

/** A quantity to change, with what it was under the name. */
export function QtyLine({
  name,
  sub,
  pill,
  value,
  onChange,
  testID,
}: {
  name: string;
  sub?: string;
  pill?: string;
  value: number;
  onChange: (n: number) => void;
  testID?: string;
}) {
  return (
    <Row between style={{ paddingVertical: 4 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt w={600}>{name}</Txt>
        {sub ? <Muted>{sub}</Muted> : null}
        {pill ? <Pill kind="warn" label={pill} /> : null}
      </View>
      <Stepper
        name={name}
        value={value}
        label={t('Quantity {names}', { names: name })}
        onType={onChange}
        onStep={(d) => onChange(Math.max(0, value + d))}
        testID={testID}
      />
    </Row>
  );
}

/** How far back the invoices go. */
export function RangePicker({ days, onDays }: { days: number; onDays: (d: number) => void }) {
  return (
    <Row gap={6}>
      {INVOICE_RANGES.map(([d, label]) => (
        <Btn
          key={d}
          small
          kind={d === days ? 'primary' : 'ghost'}
          style={{ flex: 1, paddingHorizontal: 6 }}
          label={t(label)}
          onPress={() => onDays(d)}
          testID={`range-${d}`}
        />
      ))}
    </Row>
  );
}
