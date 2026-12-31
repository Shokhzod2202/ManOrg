import { useState } from 'react';
import { Pressable, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import {
  Btn,
  C,
  Card,
  db,
  good,
  H2,
  Icon,
  LinkBtn,
  Muted,
  Pill,
  Row,
  t,
  Txt,
} from '@manorg/app-native';
import { useHabit } from '../../lib/habit';
import {
  COPY_TYPES,
  type CopyType,
  mark,
  pickCopy,
  type PickItem,
  type SellerOrder,
} from '../../shared';
import { Chips } from '../chips';

/** Ticks from picking, kept on this phone only: nothing about them is saved on the server. */
const KEY = (id: string) => `picked.${id}`;
function readPicked(id: string): string[] {
  try {
    const v = JSON.parse(db.get(KEY(id)) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const boxesOf = (i: PickItem | undefined): string | null =>
  i?.boxes && i.caseQuantity
    ? `${i.boxes === 1 ? t('{n} box', { n: 1 }) : t('{n} boxes', { n: i.boxes })}${i.loose ? ` + ${i.loose}` : ''}`
    : null;

/** The order's products; while picking, each row is a tick with "3 of 7 picked" on top. */
export function Products({
  o,
  items,
  picking,
}: {
  o: SellerOrder;
  items: PickItem[] | null;
  picking: boolean;
}) {
  const [picked, setPicked] = useState(() => readPicked(o.id));
  const byId = new Map((items ?? []).map((i) => [i.productId, i]));
  const ticked = o.lines.filter((l) => picked.includes(l.productId)).length;
  const total = o.lines.length;
  const keep = (ids: string[]) => {
    setPicked(ids);
    db.set(KEY(o.id), ids.length ? JSON.stringify(ids) : null);
  };
  return (
    <Card testID={picking ? 'pick-list' : 'order-lines'}>
      <Row between>
        <H2>{picking ? t('Pick list') : t('Products')}</H2>
        {picking ? (
          <Pill
            kind={ticked === total ? 'ok' : 'grey'}
            label={t('{n} of {total} picked', { n: ticked, total })}
          />
        ) : (
          <Muted>{total}</Muted>
        )}
      </Row>
      {picking ? (
        <View style={{ height: 8, borderRadius: 4, backgroundColor: C.greySoft }}>
          <View
            style={{
              height: 8,
              borderRadius: 4,
              backgroundColor: C.ok,
              width: `${total ? (ticked / total) * 100 : 0}%`,
            }}
          />
        </View>
      ) : null}
      <View>
        {o.lines.map((l, n) => {
          const item = byId.get(l.productId);
          const on = picked.includes(l.productId);
          const boxes = boxesOf(item);
          return (
            <Pressable
              key={l.productId}
              testID="order-line"
              disabled={!picking}
              accessibilityRole={picking ? 'checkbox' : undefined}
              accessibilityState={picking ? { checked: on } : undefined}
              onPress={() => {
                good();
                keep(on ? picked.filter((x) => x !== l.productId) : [...picked, l.productId]);
              }}
              style={{
                minHeight: 52,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                paddingVertical: 8,
                borderTopWidth: n ? 1 : 0,
                borderTopColor: C.line,
              }}
            >
              {picking ? (
                <View
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 8,
                    borderWidth: 2,
                    borderColor: on ? C.ok : C.fieldLine,
                    backgroundColor: on ? C.ok : C.card,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {on ? <Icon name="check" size={17} color={C.card} /> : null}
                </View>
              ) : null}
              <View style={{ flex: 1 }}>
                <Txt w={600} color={picking && on ? C.muted : C.ink}>
                  {l.productName}
                </Txt>
                {item?.code ? <Muted>{item.code}</Muted> : null}
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Txt w={800}>× {l.quantity}</Txt>
                {boxes ? <Muted>{boxes}</Muted> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      {picking && ticked ? (
        <LinkBtn label={t('Clear ticks')} onPress={() => keep([])} testID="pick-clear" />
      ) : null}
      {picking && items ? <PickCopy items={items} /> : null}
    </Card>
  );
}

const COPY_LABELS: Record<CopyType, string> = {
  code: mark('by Product Code'),
  barcode: mark('by Barcode'),
  full: mark('Full copy'),
};

/** Copies the list for a store's inventory app; it opens on the kind this person copies most. */
function PickCopy({ items }: { items: PickItem[] }) {
  const [usual, copiedAs] = useHabit<CopyType>('pick.copy', 'code', COPY_TYPES);
  const [chosen, setChosen] = useState<CopyType | null>(null);
  const [copied, setCopied] = useState(false);
  const type = chosen ?? usual;
  const copy = pickCopy(
    items,
    type,
    (i) => `${i.code ?? '-'}\t${i.name}\t${i.quantity}${boxesOf(i) ? ` (${boxesOf(i)})` : ''}`,
  );
  return (
    <View style={{ gap: 8 }}>
      <Muted>{t('Copy as')}</Muted>
      <Chips
        items={COPY_TYPES.map((c) => ({ id: c, label: t(COPY_LABELS[c]), testID: `copy-${c}` }))}
        on={[type]}
        onPress={(id) => {
          setChosen(id as CopyType);
          setCopied(false);
        }}
      />
      <Btn
        kind="ghost"
        icon={copied ? 'check' : 'copy'}
        label={copied ? t('Copied') : t('Copy')}
        disabled={!copy.text}
        onPress={() =>
          void Clipboard.setStringAsync(copy.text).then(() => {
            good();
            setCopied(true);
            copiedAs(type);
          })
        }
        testID="pick-copy"
      />
      {copy.missing.length ? (
        <Muted>
          {type === 'barcode'
            ? t('Left out, no unit barcode: {names}', { names: copy.missing.join(', ') })
            : t('Left out, no product code: {names}', { names: copy.missing.join(', ') })}
        </Muted>
      ) : null}
    </View>
  );
}
