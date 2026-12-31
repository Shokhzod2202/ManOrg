import { Pressable, View } from 'react-native';
import { C, Icon, Muted, Row, t, tabLabel, Txt } from '@manorg/app-native';
import { recentDay } from '../../lib/days';
import { type boardOf, madePct, mark } from '../../shared';
import { Grid } from './grid';

export type Board = ReturnType<typeof boardOf>;
interface Props {
  board: Board;
  /** Everything of a product, or only one store's part of it. */
  onMade: (productId: string, made: boolean, contractorId?: string) => void;
  /** Waiting for the server: `${productId}:${contractorId}`. */
  busy: string | null;
  /** Admins correct a store's order. */
  onCorrect?: (orderId: string) => void;
}

/** One big button for each product: how many, and how much of it is made. */
export function ProductTiles({ board, onMade, busy }: Props) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }} testID="board-products">
      {board.totals.map((x) => {
        const part = x.madeQuantity > 0;
        const ink = x.done ? C.ok : part ? C.goldInk : C.muted;
        return (
          <Pressable
            key={x.productId}
            testID="made-tile"
            accessibilityRole="button"
            accessibilityState={{ selected: x.done, busy: busy === `${x.productId}:` }}
            accessibilityHint={x.done ? t('Made. Tap to undo.') : t('Tap when made')}
            disabled={busy !== null}
            onPress={() => onMade(x.productId, !x.done)}
            style={({ pressed }) => ({
              flexGrow: 1,
              flexBasis: '46%',
              minHeight: 118,
              borderRadius: C.cardRadius ?? 20,
              borderWidth: 1.5,
              borderColor: x.done ? C.ok : part ? C.gold : C.line,
              backgroundColor: x.done ? C.okSoft : C.card,
              padding: 12,
              gap: 4,
              justifyContent: 'space-between',
              opacity: pressed || busy === `${x.productId}:` ? 0.6 : 1,
            })}
          >
            <Txt w={700} size={14} numberOfLines={2}>
              {x.productName}
            </Txt>
            <Txt w={800} size={30} style={{ lineHeight: 36 }} maxFontSizeMultiplier={1.2}>
              {x.quantity}
            </Txt>
            <Row gap={4}>
              {x.done ? <Icon name="check" size={14} color={ink} /> : null}
              <Txt size={12} w={700} color={ink} style={{ flex: 1 }}>
                {x.done
                  ? t('Made')
                  : part
                    ? t('{made} of {total} made', { made: x.madeQuantity, total: x.quantity })
                    : t('To make')}
              </Txt>
            </Row>
            <View style={{ height: 5, borderRadius: 3, backgroundColor: C.greySoft }}>
              <View
                style={{
                  height: 5,
                  borderRadius: 3,
                  width: `${madePct(x)}%`,
                  backgroundColor: x.done ? C.ok : C.gold,
                }}
              />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A line for each store, a column for each product; the totals and "Made" at the bottom. */
export function StoreTable({ board, onMade, busy, onCorrect }: Props) {
  const several = board.dates.length > 1;
  return (
    <Grid
      testID="board-list"
      corner={t('Store')}
      columns={board.totals.map((x) => ({ key: x.productId, label: x.productName }))}
      rows={[
        ...board.orders.map((o) => {
          const lines = new Map(o.lines.map((l) => [l.productId, l]));
          return {
            key: o.orderId,
            head: (
              <StoreHead
                name={o.contractor.name}
                under={[
                  several ? recentDay(o.deliveryDate) : null,
                  o.approxTime
                    ? `${o.approxTime.start}–${o.approxTime.end}`
                    : tabLabel(mark('No time set')),
                ]
                  .filter(Boolean)
                  .join(' · ')}
                onCorrect={onCorrect && (() => onCorrect(o.orderId))}
              />
            ),
            cells: board.totals.map((x) => <Number key="q" n={lines.get(x.productId)?.quantity} />),
          };
        }),
        {
          key: 'total',
          strong: true,
          head: <Txt w={800}>{t('Total')}</Txt>,
          cells: board.totals.map((x) => <Number key="q" n={x.quantity} strong />),
        },
        {
          key: 'made',
          head: <Txt w={800}>{t('Made')}</Txt>,
          cells: board.totals.map((x) => (
            <Tick
              key="t"
              done={x.done}
              part={x.madeQuantity > 0}
              label={x.productName}
              disabled={busy !== null}
              onPress={() => onMade(x.productId, !x.done)}
            />
          )),
        },
      ]}
    />
  );
}

/** A line for each product, a column for each store; each store's part can be ticked by itself. */
export function ProductTable({ board, onMade, busy, onCorrect }: Props) {
  return (
    <Grid
      testID="board-matrix"
      cell={78}
      corner={t('Product')}
      columns={[
        { key: 'total', label: t('Total') },
        { key: 'made', label: t('Made') },
        ...board.orders.map((o) => ({
          key: o.orderId,
          label: o.contractor.name,
          under: onCorrect ? (
            <Correct name={o.contractor.name} onPress={() => onCorrect(o.orderId)} />
          ) : null,
        })),
      ]}
      rows={board.totals.map((x) => ({
        key: x.productId,
        head: (
          <Txt w={700} size={13} numberOfLines={2}>
            {x.productName}
          </Txt>
        ),
        cells: [
          <Number key="q" n={x.quantity} strong />,
          <Tick
            key="t"
            done={x.done}
            part={x.madeQuantity > 0}
            label={x.productName}
            disabled={busy !== null}
            onPress={() => onMade(x.productId, !x.done)}
          />,
          ...board.orders.map((o) => {
            const l = o.lines.find((y) => y.productId === x.productId);
            return l ? (
              <Tick
                key={o.orderId}
                n={l.quantity}
                done={l.madeQuantity >= l.quantity}
                part={l.madeQuantity > 0}
                label={t('{product} for {contractor}', {
                  product: x.productName,
                  contractor: o.contractor.name,
                })}
                disabled={busy !== null}
                onPress={() => onMade(x.productId, l.madeQuantity < l.quantity, o.contractor.id)}
              />
            ) : (
              <Number key={o.orderId} />
            );
          }),
        ],
      }))}
    />
  );
}

function Number({ n, strong }: { n?: number; strong?: boolean }) {
  return (
    <Txt
      w={strong ? 800 : 600}
      size={strong ? 17 : 15}
      color={n ? C.ink : C.fieldLine}
      maxFontSizeMultiplier={1.2}
    >
      {n ?? '·'}
    </Txt>
  );
}

function StoreHead({
  name,
  under,
  onCorrect,
}: {
  name: string;
  under: string;
  onCorrect?: () => void;
}) {
  return (
    <Row gap={4}>
      <View style={{ flex: 1 }}>
        <Txt w={700} size={13} numberOfLines={2} maxFontSizeMultiplier={1.2}>
          {name}
        </Txt>
        <Muted numberOfLines={1}>{under}</Muted>
      </View>
      {onCorrect ? <Correct name={name} onPress={onCorrect} /> : null}
    </Row>
  );
}

function Correct({ name, onPress }: { name: string; onPress: () => void }) {
  return (
    <Pressable
      testID="correct-order"
      accessibilityRole="button"
      accessibilityLabel={t('Correct {name}', { name })}
      onPress={onPress}
      hitSlop={{ top: 14, bottom: 14, left: 14, right: 8 }}
      style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
    >
      <Icon name="edit" size={17} color={C.main} />
    </Pressable>
  );
}

/** Made or not: with a number it is one store's part. */
function Tick({
  n,
  done,
  part,
  label,
  disabled,
  onPress,
}: {
  n?: number;
  done: boolean;
  part: boolean;
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID="made-tick"
      accessibilityRole="checkbox"
      accessibilityState={{ checked: done ? true : part ? 'mixed' : false }}
      accessibilityLabel={`${label}: ${n ?? ''} ${t('Made')}`}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minWidth: 44,
        height: 44,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        opacity: pressed ? 0.5 : 1,
      })}
    >
      {n === undefined ? null : <Number n={n} />}
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: 8,
          borderWidth: 2,
          borderColor: done ? C.ok : part ? C.gold : C.fieldLine,
          backgroundColor: done ? C.ok : part ? C.goldSoft : C.card,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {done ? <Icon name="check" size={15} color={C.card} /> : null}
      </View>
    </Pressable>
  );
}
