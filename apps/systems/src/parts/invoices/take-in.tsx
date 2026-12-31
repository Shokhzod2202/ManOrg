import { useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  C,
  ErrorNote,
  Field,
  good,
  Loaded,
  Muted,
  Pill,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
} from '@manorg/app-native';
import {
  type Invoice,
  NEW,
  posWarning,
  SKIP,
  type StockState,
  type TakeInPreview,
  takeInLines,
  type TakeInRow,
  takeInRows,
} from '../../shared';
import { ConfirmSheet } from '../confirm-sheet';
import { DateField } from '../date-field';
import { type Pick, PickField, PickSheet } from '../pick-item';
import { QtyLine } from './bits';

/** The delivery and this store's stock: take it in, or take back out what did not come. */
export function StockActions({ i, onChanged }: { i: Invoice; onChanged: () => void }) {
  const path = `/market/stock/receive-delivery/${i.id}`;
  const state = useLoad<TakeInPreview & StockState>(path);
  const [open, setOpen] = useState<'in' | 'out' | null>(null);
  const s = state.data;
  const auto = s?.autoStockIn;
  const waiting = auto?.on && (i.status === 'completed' || i.status === 'change_requested');
  const takeOut =
    s?.received && s.takeOut && !(auto?.corrected && s.takeOut.correction === 'approved')
      ? s.takeOut
      : null;
  const done = () => {
    good();
    setOpen(null);
    void state.reload();
    onChanged();
  };
  return (
    <Loaded state={state}>
      {(p) => (
        <View style={{ gap: 10 }} testID="stock-actions">
          {p.received ? (
            <Pill
              kind="ok"
              label={auto?.received ? t('In stock · Auto Stock In') : t('In stock')}
            />
          ) : open === 'in' ? (
            <TakeIn path={path} p={p} onDone={done} onCancel={() => setOpen(null)} />
          ) : (
            <Btn
              label={t('Take into stock')}
              icon="stock"
              onPress={() => setOpen('in')}
              testID="take-in-open"
            />
          )}
          {waiting && !p.received ? (
            <Muted>
              {t(
                'Auto Stock In is on: this delivery goes into stock by itself once it is accepted.',
              )}
            </Muted>
          ) : null}
          {auto?.corrected ? (
            <Muted>{t('Auto Stock In changed the stock to the approved correction.')}</Muted>
          ) : null}
          {takeOut && open === 'out' ? (
            <TakeOut path={path} plan={takeOut} onDone={done} onCancel={() => setOpen(null)} />
          ) : takeOut ? (
            <Btn
              kind="ghost"
              label={t('Take out of stock')}
              onPress={() => setOpen('out')}
              testID="take-out-open"
            />
          ) : null}
        </View>
      )}
    </Loaded>
  );
}

/**
 * Each delivered product goes to the store's item with the same barcode, or the one matched last
 * time; every choice is shown and can be changed before it is saved. With a POS, a product it has
 * not got is flagged and left out of stock until the owner registers it (issue 209).
 */
function TakeIn({
  path,
  p,
  onDone,
  onCancel,
}: {
  path: string;
  p: TakeInPreview;
  onDone: () => void;
  onCancel: () => void;
}) {
  const own = useLoad<{ items: Pick[] }>('/market/products?limit=100');
  const [rows, setRows] = useState(() => takeInRows(p));
  const [names, setNames] = useState<Record<string, string>>({});
  const [picking, setPicking] = useState<string | null>(null);
  const act = useAction();
  const created = p.lines.filter((l) => rows[l.supplierProductId]?.productId === NEW).length;
  const kept = p.lines.filter((l) => rows[l.supplierProductId]?.productId !== SKIP).length;
  const missing = p.lines.filter((l) => !rows[l.supplierProductId]?.productId).length;
  const set = (id: string, part: Partial<TakeInRow>) =>
    setRows((r) => ({ ...r, [id]: { ...r[id]!, ...part } }));
  const line = p.lines.find((l) => l.supplierProductId === picking);
  const choices: Pick[] = [
    ...(p.canCreate ? [{ id: NEW, name: t('Add as a new item') }] : []),
    ...(!p.canCreate && p.posName ? [{ id: SKIP, name: t('Leave it out of stock') }] : []),
    ...(line?.match && !own.data?.items.some((o) => o.id === line.match!.id) ? [line.match] : []),
    ...(own.data?.items ?? []),
  ];
  const save = () =>
    act.run(async () => {
      await api.post(path, { lines: takeInLines(p, rows) });
      onDone();
    });
  return (
    <View style={{ gap: 14 }} testID="receive">
      {p.lines.map((l) => {
        const r = rows[l.supplierProductId]!;
        const matched = l.match && r.productId === l.match.id ? l.match : null;
        const name =
          r.productId === NEW
            ? t('Add as a new item')
            : r.productId === SKIP
              ? t('Leave it out of stock')
              : (matched?.name ?? names[r.productId] ?? t('Choose your item'));
        const warning = r.productId === NEW ? null : posWarning(l.stockStatus);
        return (
          <View
            key={l.supplierProductId}
            style={{ gap: 8, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 12 }}
          >
            <Row between wrap>
              <Txt w={700} style={{ flexShrink: 1 }}>
                {l.productName}
              </Txt>
              {matched ? (
                <Pill
                  kind={matched.by === 'barcode' ? 'ok' : 'grey'}
                  label={matched.by === 'barcode' ? t('Same barcode') : t('Matched before')}
                />
              ) : r.productId === NEW ? (
                <Pill label={t('New item')} />
              ) : l.barcodes.length || r.productId === SKIP ? null : (
                <Pill kind="bad" label={t('No barcode')} />
              )}
            </Row>
            {l.barcodes.length ? <Muted>{l.barcodes.join(' · ')}</Muted> : null}
            {warning ? (
              <Txt size={13} w={700} color={C.red} testID="pos-badge">
                {t(warning, { pos: p.posName ?? '' })}
              </Txt>
            ) : null}
            <PickField
              label={t('Your item')}
              value={name}
              onPress={() => setPicking(l.supplierProductId)}
              testID="receive-item"
            />
            {r.productId === SKIP ? null : (
              <Row style={{ alignItems: 'flex-start' }}>
                <View style={{ width: 104 }}>
                  <Field
                    label={t('Quantity')}
                    value={r.quantity}
                    onChangeText={(v) =>
                      set(l.supplierProductId, { quantity: v.replace(/\D/g, '').slice(0, 6) })
                    }
                    keyboardType="number-pad"
                    selectTextOnFocus
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <DateField
                    label={t('Expires on')}
                    value={r.expiresOn}
                    onChange={(v) => set(l.supplierProductId, { expiresOn: v })}
                  />
                </View>
              </Row>
            )}
          </View>
        );
      })}
      <PickSheet
        open={line !== undefined}
        title={line?.productName ?? ''}
        items={choices}
        chosen={line ? rows[line.supplierProductId]?.productId : undefined}
        onClose={() => setPicking(null)}
        onPick={(x) => {
          setNames((n) => ({ ...n, [x.id]: x.name }));
          set(picking!, { productId: x.id });
          setPicking(null);
        }}
      />
      {created ? (
        <Muted>
          {created === 1
            ? t('1 new item will be added to your items, with the supplier’s name and barcodes.')
            : t(
                '{n} new items will be added to your items, with the supplier’s name and barcodes.',
                { n: created },
              )}
        </Muted>
      ) : null}
      {missing ? <Muted>{t('Choose your item for {n} more.', { n: missing })}</Muted> : null}
      {p.lines.length > kept ? (
        <Muted testID="receive-left-out">
          {t('{n} stay out of stock. To include them, register them in {pos} first.', {
            n: p.lines.length - kept,
            pos: p.posName ?? '',
          })}
        </Muted>
      ) : null}
      <ErrorNote error={act.error ?? own.error} />
      <Btn
        label={t('Add to stock')}
        busy={act.busy}
        disabled={missing > 0 || !kept}
        onPress={() => void save()}
        testID="take-in-save"
      />
      <Btn kind="ghost" label={t('Cancel')} onPress={onCancel} />
    </View>
  );
}

/** How many of each item to take back out; the suggestion is filled in and can be changed. */
function TakeOut({
  path,
  plan,
  onDone,
  onCancel,
}: {
  path: string;
  plan: NonNullable<StockState['takeOut']>;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [qty, setQty] = useState<Record<string, number>>(() =>
    Object.fromEntries(plan.lines.map((l) => [l.productId, l.suggested])),
  );
  const [asking, setAsking] = useState(false);
  const act = useAction();
  const total = plan.lines.reduce((n, l) => n + (qty[l.productId] ?? 0), 0);
  const save = () =>
    act.run(async () => {
      await api.post(`${path}/take-out`, {
        lines: plan.lines.map((l) => ({ productId: l.productId, quantity: qty[l.productId] ?? 0 })),
      });
      setAsking(false);
      onDone();
    });
  return (
    <View style={{ gap: 10 }} testID="take-out">
      <Muted>
        {plan.correction === 'approved'
          ? t(
              'The correction was approved. Filled in: what came into stock beyond the corrected amounts.',
            )
          : plan.correction === 'rejected'
            ? t(
                'The supplier did not accept the correction. Take out only what really did not come.',
              )
            : t(
                'Your correction is not answered yet. Take out what did not come; if you take all of it out, you can take the right amounts in again.',
              )}
      </Muted>
      {plan.lines.map((l) => (
        <QtyLine
          key={l.productId}
          name={l.productName}
          sub={t('In stock from this delivery: {n}', { n: l.inStock })}
          value={qty[l.productId] ?? 0}
          onChange={(n) => setQty({ ...qty, [l.productId]: Math.min(n, l.inStock) })}
        />
      ))}
      <Btn
        label={t('Take out of stock')}
        disabled={total <= 0}
        onPress={() => setAsking(true)}
        testID="take-out-save"
      />
      <Btn kind="ghost" label={t('Cancel')} onPress={onCancel} />
      <ConfirmSheet
        open={asking}
        title={t('Take out of stock')}
        text={t('Take {n} items out of stock?', { n: total })}
        busy={act.busy}
        error={act.error}
        onConfirm={() => void save()}
        onCancel={() => setAsking(false)}
      />
    </View>
  );
}
