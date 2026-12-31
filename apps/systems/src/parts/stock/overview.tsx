import { Pressable, ScrollView, View } from 'react-native';
import { Btn, C, Card, grouped, H2, Muted, Row, t, Txt, won } from '@manorg/app-native';
import { inStockLine } from '../../lib/stock-words';
import { STOCK_TILES, type StockFilter, type StockStatus, tileCount } from '../../shared';

/** What the stock is worth, and what needs doing; a tile shows those items below. */
export function Overview({
  s,
  filter,
  onFilter,
  onCount,
  onStockIn,
}: {
  s: StockStatus;
  filter: StockFilter;
  onFilter: (f: StockFilter) => void;
  onCount: () => void;
  onStockIn: () => void;
}) {
  const sum = s.summary;
  const tones = { ok: C.ok, warn: C.goldInk, bad: C.red, grey: C.muted };
  return (
    <Card testID="stock-overview">
      {sum.neverStocked ? (
        <>
          <H2>{t('Your stock starts at 0')}</H2>
          <Muted>
            {t(
              'Nothing was stocked in or counted yet, so the numbers start from 0. A sale of more than you have stays at 0 and the item needs a count. Count what is on your shelves once; after that, deliveries you take in and sales keep it right.',
            )}
          </Muted>
          <Row wrap>
            <Btn small label={t('Count my shelves')} onPress={onCount} />
            <Btn small kind="ghost" label={t('Stock in')} onPress={onStockIn} />
          </Row>
        </>
      ) : s.money && sum.valueAtCost !== null ? (
        <View>
          <Row between>
            <Muted>{t('Your stock is worth')}</Muted>
            <Txt size={20} w={800} testID="stock-worth">
              {won(sum.valueAtCost)}
            </Txt>
          </Row>
          <Muted>
            {t('{amount} at shelf prices', { amount: won(sum.valueAtPrice ?? 0) })} ·{' '}
            {inStockLine(sum.inStock, sum.units)}
          </Muted>
          {sum.uncostedUnits ? (
            <Muted>
              {t('{n} units without a bought price are left out.', {
                n: grouped(sum.uncostedUnits),
              })}
            </Muted>
          ) : null}
        </View>
      ) : (
        <Muted>{inStockLine(sum.inStock, sum.units)}</Muted>
      )}
      <Muted>{t('Tap one to see those items')}</Muted>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -16 }}
        contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}
      >
        {STOCK_TILES.map(([f, label, tone]) => {
          const on = filter === f;
          const n = tileCount(f, sum);
          return (
            <Pressable
              key={f}
              testID={`tile-${f}`}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => onFilter(on ? 'all' : f)}
              style={({ pressed }) => ({
                minWidth: 104,
                minHeight: 64,
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 14,
                borderWidth: 1.5,
                borderColor: on ? C.main : C.line,
                backgroundColor: on ? C.mainSoft : C.card,
                opacity: pressed ? 0.75 : 1,
              })}
            >
              <Row between>
                <Txt size={20} w={800} color={n ? tones[tone] : C.muted}>
                  {n}
                </Txt>
                <Txt w={700} color={C.main}>
                  {on ? '✕' : '›'}
                </Txt>
              </Row>
              <Txt size={13} w={600} numberOfLines={1}>
                {t(label)}
              </Txt>
            </Pressable>
          );
        })}
      </ScrollView>
    </Card>
  );
}
