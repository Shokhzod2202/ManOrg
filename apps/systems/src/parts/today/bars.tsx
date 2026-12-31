import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { C, Muted, Row, t, Txt, won } from '@manorg/app-native';
import { recentDay, seoulDate } from '../../lib/days';
import { dayNamed, type SalesReport } from '../../shared';
import { useMoves } from './motion';

/** Front from and to, top and side: the same four shades as the website's bars. */
const PLAIN = ['#b9c9fb', '#8ea8f5', '#d6e0fd', '#7290ea'] as const;
const LIT = ['#4f7bff', '#2456e6', '#8eaaff', '#1a43bd'] as const;
type Shades = readonly [string, string, string, string];

const STAGE = 150;
const TIP = 30;

/** One block with a top and a side, `d` deep. */
function Block({
  id,
  w,
  h,
  d,
  shades: [from, to, top, side],
  waiting,
}: {
  id: string;
  w: number;
  h: number;
  d: number;
  shades: Shades;
  waiting: boolean;
}) {
  return (
    <Svg width={w + d} height={h + d} aria-hidden opacity={waiting ? 0.3 : 1}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={from} />
          <Stop offset="1" stopColor={to} />
        </LinearGradient>
      </Defs>
      <Path d={`M0 ${d}L${d} 0H${w + d}L${w} ${d}Z`} fill={top} />
      <Path d={`M${w} ${d}L${w + d} 0V${h}L${w} ${h + d}Z`} fill={side} />
      <Rect x={0} y={d} width={w} height={h} rx={Math.min(3, w / 3)} fill={`url(#${id})`} />
      {waiting ? (
        <Rect
          x={0.75}
          y={d + 0.75}
          width={Math.max(0, w - 1.5)}
          height={h - 1.5}
          fill="none"
          stroke={LIT[1]}
          strokeWidth={1.5}
          strokeDasharray="4 3"
        />
      ) : null}
    </Svg>
  );
}

/**
 * The days as 3D bars that rise one after another; the last (today) is lit. A tap picks a day and
 * shows what sold on it. Before today's first sale its bar is a soft placeholder.
 */
export function SalesBars({
  r,
  picked,
  onPick,
  name,
}: {
  r: SalesReport;
  picked: string | null;
  onPick: (date: string | null) => void;
  name: (date: string) => string;
}) {
  const move = useMoves();
  const [width, setWidth] = useState(0);
  const month = r.period === 'month';
  const d = month ? 4 : 9;
  const gap = d + (month ? 1 : 6);
  const n = r.days.length;
  const w = n && width ? (width - d - gap * (n - 1)) / n : 0;
  const max = Math.max(1, ...r.days.map((x) => x.total));
  const lit = picked ? r.days.findIndex((x) => x.date === picked) : n - 1;
  const today = seoulDate();
  return (
    <View
      testID="sales-bars"
      accessibilityLabel={t('Sales by day')}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      <View style={{ height: STAGE + TIP, flexDirection: 'row', gap }}>
        {w > 0
          ? r.days.map((x, i) => {
              const waiting = !x.total && x.date === today && !picked;
              const h = waiting ? STAGE * 0.22 : Math.max(4, ((STAGE - d) * x.total) / max);
              const tip =
                i !== lit
                  ? null
                  : x.total > 0 || picked
                    ? won(x.total)
                    : x.date === today
                      ? t('No sales yet today')
                      : null;
              return (
                <Pressable
                  key={x.date}
                  testID={`sales-day-${x.date}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: picked === x.date }}
                  accessibilityLabel={`${recentDay(x.date)} · ${won(x.total)}`}
                  onPress={() => onPick(picked === x.date ? null : x.date)}
                  style={{ width: w, height: '100%', zIndex: i === lit ? 1 : 0 }}
                >
                  <Animated.View
                    style={[
                      { position: 'absolute', left: 0, bottom: 0, transformOrigin: '50% 100%' },
                      move.rise(150 + i * (month ? 25 : 70)),
                    ]}
                  >
                    <Block
                      id={`bar${i}`}
                      w={w}
                      h={h}
                      d={d}
                      waiting={waiting}
                      shades={
                        waiting || (i === lit && x.total)
                          ? LIT
                          : x.total
                            ? PLAIN
                            : [C.line, C.line, C.greySoft, C.fieldLine]
                      }
                    />
                  </Animated.View>
                  {tip ? (
                    <Animated.View
                      key={`${x.date}${picked ?? ''}`}
                      style={[
                        {
                          position: 'absolute',
                          bottom: h + d + 6,
                          width: 160,
                          alignItems: i < n / 2 ? 'flex-start' : 'flex-end',
                        },
                        i < n / 2 ? { left: 0 } : { right: -d },
                        move.settle(picked ? 0 : 900),
                      ]}
                    >
                      <Tip text={tip} soft={!x.total && !picked} />
                    </Animated.View>
                  ) : null}
                </Pressable>
              );
            })
          : null}
      </View>
      <View style={{ height: 18, marginTop: 8 }}>
        {w > 0
          ? r.days.map((x, i) =>
              dayNamed(i, n - 1, lit, month) && !(month && i !== lit && Math.abs(i - lit) < 2) ? (
                <Txt
                  key={x.date}
                  size={11}
                  w={i === lit ? 700 : 500}
                  color={i === lit ? C.main : C.muted}
                  center
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.1}
                  style={{ position: 'absolute', width: 44, left: i * (w + gap) + w / 2 - 22 }}
                >
                  {name(x.date)}
                </Txt>
              ) : null,
            )
          : null}
      </View>
    </View>
  );
}

const Tip = ({ text, soft }: { text: string; soft: boolean }) => (
  <View
    style={{
      paddingHorizontal: 8,
      paddingVertical: 1,
      borderRadius: 99,
      backgroundColor: soft ? C.card : C.mainSoft,
      borderWidth: soft ? 1 : 0,
      borderColor: C.line,
    }}
  >
    <Txt size={12} w={700} color={soft ? C.muted : C.main} numberOfLines={1}>
      {text}
    </Txt>
  </View>
);

/** A money bar that fills from empty to its share. */
export function MoneyBar({
  label,
  value,
  share,
  note,
  tone,
  delay = 0,
  thin,
}: {
  label: string;
  value: string;
  share: number;
  note?: string;
  tone?: 'up' | 'down';
  delay?: number;
  thin?: boolean;
}) {
  const move = useMoves();
  const [from, to] =
    tone === 'up'
      ? ['#4cb85c', '#1f5f27']
      : tone === 'down'
        ? ['#f0b34a', '#e0a43a']
        : ['#6f95ff', '#2456e6'];
  const height = thin ? 8 : 12;
  return (
    <View style={{ gap: 6 }}>
      <Row between gap={12}>
        <Txt size={14} numberOfLines={1} style={{ flex: 1 }}>
          {label}
        </Txt>
        <Txt size={14} w={800}>
          {value}
        </Txt>
      </Row>
      <View style={{ height, borderRadius: 99, backgroundColor: C.line, overflow: 'hidden' }}>
        <Animated.View
          style={[
            {
              height,
              width: `${Math.max(0, Math.min(100, share * 100))}%`,
              borderRadius: 99,
              backgroundColor: to,
              backgroundImage: `linear-gradient(90deg, ${from}, ${to})`,
              transformOrigin: '0% 50%',
            },
            move.fill(delay),
          ]}
        />
      </View>
      {note ? <Muted>{note}</Muted> : null}
    </View>
  );
}

/** Small bars that rise one after another; `lit` stands out. Large ones carry their value. */
export function MiniBars({
  values,
  labels,
  lit,
  format,
  big,
}: {
  values: number[];
  labels: string[];
  lit: number;
  format: (n: number) => string;
  big?: boolean;
}) {
  const move = useMoves();
  const max = Math.max(1, ...values);
  const stage = big ? 102 : 36;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={labels.map((l, i) => `${l} ${format(values[i]!)}`).join(', ')}
      style={big ? { gap: 4 } : { width: 48 }}
    >
      <View
        style={{
          height: stage + (big ? 18 : 0),
          flexDirection: 'row',
          alignItems: 'flex-end',
          gap: big ? 8 : 2,
        }}
      >
        {values.map((v, i) => (
          <View key={i} style={{ flex: 1, justifyContent: 'flex-end' }}>
            {big && v ? (
              // Wider than its bar, so "180 тыс." fits on a small phone.
              <View style={{ alignSelf: 'center', width: 60 }}>
                <Txt size={10} w={700} center numberOfLines={1} maxFontSizeMultiplier={1}>
                  {format(v)}
                </Txt>
              </View>
            ) : null}
            <Animated.View
              style={[
                {
                  height: Math.max(v ? 4 : 2, (v / max) * stage),
                  borderTopLeftRadius: big ? 6 : 4,
                  borderTopRightRadius: big ? 6 : 4,
                  borderBottomLeftRadius: 1,
                  borderBottomRightRadius: 1,
                  backgroundColor: v ? C.main : C.greySoft,
                  opacity: v && i !== lit ? 0.45 : 1,
                  transformOrigin: '50% 100%',
                },
                move.rise(150 + i * 60),
              ]}
            />
          </View>
        ))}
      </View>
      {big ? (
        <Row gap={8}>
          {labels.map((l, i) => (
            <Txt
              key={i}
              size={11}
              w={i === lit ? 700 : 500}
              color={i === lit ? C.main : C.muted}
              center
              style={{ flex: 1 }}
            >
              {l}
            </Txt>
          ))}
        </Row>
      ) : null}
    </View>
  );
}
