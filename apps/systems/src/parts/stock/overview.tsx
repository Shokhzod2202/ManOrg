import { Pressable, ScrollView, View } from 'react-native';
import { Btn, C, Card, H2, Muted, Row, t, Txt, won } from '@manorg/app-native';
import { inStockLine } from '../../lib/stock-words';
import { STOCK_TILES, type StockFilter, type StockStatus, tileCount } from '../../shared';

/** What the stock is worth, and what needs doing; a tile shows those items below. */
export function Overview({
  s,
  filter,
  onFilter,
  onCount,
  onStockIn,
  onStatistics,
}: {
  s: StockStatus;
  filter: StockFilter;
  onFilter: (f: StockFilter) => void;
  onCount: () => void;
  onStockIn: () => void;
  onStatistics: () => void;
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
      ) : (
        <Row between>
          {s.money && sum.valueAtCost !== null ? (
            <View style={{ flexShrink: 1 }}>
              <Muted>{t('Your stock is worth')}</Muted>
              <Txt size={20} w={800} testID="stock-worth">
                {won(sum.valueAtCost)}
              </Txt>
            </View>
          ) : (
            <Txt w={700}>{inStockLine(sum.inStock)}</Txt>
          )}
          {/* Drawn by the website, signed in. */}
          <Btn
            small
            kind="ghost"
            label={t('Stock Statistics')}
            onPress={onStatistics}
            testID="stock-statistics"
          />
        </Row>
      )}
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
