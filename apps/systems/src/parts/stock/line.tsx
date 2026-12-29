import { memo, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { Btn, C, Icon, type IconName, Muted, t, Txt } from '@manorg/app-native';

/** Room for the number and each small button, so the columns stay straight down the list. */
export const NUM = 74;
const TOOL = 44;

function Tool({
  icon,
  label,
  color,
  back,
  onPress,
  testID,
}: {
  icon: IconName;
  label: string;
  color: string;
  back: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width: TOOL,
        height: TOOL,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 11,
          backgroundColor: back,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name={icon} size={20} color={color} />
      </View>
    </Pressable>
  );
}

export interface LineProps {
  id: string;
  name: string;
  /** Short words in a warning colour before the rest. */
  flags?: { text: string; bad: boolean }[];
  meta: string;
  number: string;
  under?: string;
  red?: boolean;
  open: boolean;
  first?: boolean;
  onToggle: (id: string) => void;
  /** Set where the item can be ordered. */
  onOrder?: (id: string, name: string) => void;
  ordered?: boolean;
  stopped?: boolean;
  onSelling?: (id: string, selling: boolean) => void;
  testID: string;
  children?: ReactNode;
}

/**
 * One item of a stock list, made to be checked quickly: the name, a short line, the number, then
 * the truck and Stop selling. A tap opens the item. Drawn again only when its own data changes.
 */
export const StockLine = memo(function StockLine(p: LineProps) {
  const { id, name } = p;
  return (
    <View
      style={{
        backgroundColor: p.open ? C.mainSoft : C.card,
        borderTopWidth: p.first ? 0 : 1,
        borderTopColor: C.line,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: 6 }}>
        <Pressable
          testID={p.testID}
          accessibilityRole="button"
          accessibilityState={{ expanded: p.open }}
          onPress={() => p.onToggle(id)}
          style={({ pressed }) => ({
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            minHeight: 58,
            paddingLeft: 14,
            paddingVertical: 8,
            gap: 8,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <View style={{ flex: 1 }}>
            <Txt w={700} color={p.stopped ? C.muted : C.ink} numberOfLines={2}>
              {name}
            </Txt>
            {p.stopped ? (
              <Muted>{t('Stopped selling')}</Muted>
            ) : (
              <Muted>
                {(p.flags ?? []).map((f) => (
                  <Txt key={f.text} size={13} w={700} color={f.bad ? C.red : C.goldInk}>
                    {f.text}
                    {p.meta || f !== p.flags!.at(-1) ? ' · ' : ''}
                  </Txt>
                ))}
                {p.meta}
              </Muted>
            )}
          </View>
          {p.stopped && p.onSelling ? null : (
            <View style={{ width: NUM, alignItems: 'flex-end', paddingRight: 6 }}>
              <Txt
                size={17}
                w={800}
                color={p.red ? C.red : C.ink}
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{ fontVariant: ['tabular-nums'] }}
                testID="on-hand"
              >
                {p.number}
              </Txt>
              {p.under ? (
                <Muted size={12} numberOfLines={1}>
                  {p.under}
                </Muted>
              ) : null}
            </View>
          )}
        </Pressable>
        {p.stopped && p.onSelling ? (
          <Btn
            small
            kind="ghost"
            label={t('Sell again')}
            a11y={t('Sell {name} again', { name })}
            onPress={() => p.onSelling!(id, true)}
            testID="sell-again"
          />
        ) : null}
        {p.onOrder && !p.stopped ? (
          <Tool
            icon={p.ordered ? 'check' : 'truckOpen'}
            label={
              p.ordered ? t('Added. Add more {name}', { name }) : t('Add {name} to truck', { name })
            }
            color={p.ordered ? C.ok : C.main}
            back={p.ordered ? C.okSoft : C.mainSoft}
            onPress={() => p.onOrder!(id, name)}
            testID="stock-add-truck"
          />
        ) : null}
        {p.onSelling && !p.stopped ? (
          <Tool
            icon="hide"
            label={t('Stop selling {name}', { name })}
            color={C.muted}
            back="transparent"
            onPress={() => p.onSelling!(id, false)}
            testID="stop-selling"
          />
        ) : null}
      </View>
      {p.open ? (
        <View style={{ paddingHorizontal: 14, paddingBottom: 14 }}>{p.children}</View>
      ) : null}
    </View>
  );
});

/** What the number on the right means, once above the list. */
export function LineHead({ number, tools }: { number: string; tools: number }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        paddingLeft: 14,
        paddingRight: 6 + tools * TOOL,
        paddingVertical: 8,
        backgroundColor: C.card,
        borderTopLeftRadius: C.cardRadius ?? 22,
        borderTopRightRadius: C.cardRadius ?? 22,
        borderBottomWidth: 1,
        borderBottomColor: C.line,
      }}
    >
      <Muted style={{ flex: 1 }}>{t('Item')}</Muted>
      <Muted style={{ paddingRight: 6 }}>{number}</Muted>
    </View>
  );
}
