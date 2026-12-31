import { useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  ErrorNote,
  good,
  H2,
  Loaded,
  Muted,
  Sheet,
  t,
  useAction,
  useLoad,
} from '@manorg/app-native';
import type { SellerOrder } from '../../shared';
import { ConfirmSheet } from '../confirm-sheet';
import { QtyLine } from '../invoices/bits';
import { PickSheet } from '../pick-item';

interface Product {
  id: string;
  name: string;
  available: boolean;
  sortOrder: number;
}

/** An admin corrects one store's order. The store is told and the change is recorded. */
export function CorrectOrder({
  orderId,
  onClose,
  onSaved,
}: {
  orderId: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const order = useLoad<SellerOrder>(orderId ? `/orders/${orderId}` : null);
  const products = useLoad<{ items: Product[] }>(orderId ? '/products' : null);
  return (
    <Sheet open={orderId !== null} onClose={onClose} testID="correct-sheet">
      <Loaded state={order}>
        {(o) => (
          <Form
            key={`${o.id} ${o.version}`}
            order={o}
            products={products.data?.items ?? []}
            onClose={onClose}
            onSaved={onSaved}
            onOld={order.reload}
          />
        )}
      </Loaded>
    </Sheet>
  );
}

function Form({
  order,
  products,
  onClose,
  onSaved,
  onOld,
}: {
  order: SellerOrder;
  products: Product[];
  onClose: () => void;
  onSaved: () => void;
  onOld: () => Promise<void>;
}) {
  const [qty, setQty] = useState<{ id: string; name: string; was: number; n: number }[]>(() =>
    order.lines.map((l) => ({
      id: l.productId,
      name: l.productName,
      was: l.quantity,
      n: l.quantity,
    })),
  );
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState(false);
  const act = useAction();
  const left = qty.filter((x) => x.n > 0);
  const changed = qty.some((x) => x.n !== x.was);
  const save = async () => {
    const ok = await act.run(async () => {
      await api.put(
        `/orders/${order.id}/lines`,
        { lines: left.map((x) => ({ productId: x.id, quantity: x.n })) },
        { ifMatch: order.version },
      );
      return true;
    });
    setAsking(false);
    if (!ok) return void onOld();
    good();
    onSaved();
  };
  const others = products
    .filter((p) => p.available && !qty.some((x) => x.id === p.id))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  return (
    <View style={{ gap: 10 }}>
      <H2>{t('Correct {name}', { name: order.contractor.name })}</H2>
      <Muted>
        {t('Set 0 to remove a product. The store is notified and the change is recorded.')}
      </Muted>
      {qty.map((x) => (
        <QtyLine
          key={x.id}
          name={x.name}
          sub={x.n === x.was ? undefined : `${x.was} → ${x.n}`}
          value={x.n}
          onChange={(n) => setQty((q) => q.map((y) => (y.id === x.id ? { ...y, n } : y)))}
          testID="correct-qty"
        />
      ))}
      {others.length ? (
        <Btn
          kind="ghost"
          icon="plus"
          label={t('Add a product')}
          onPress={() => setAdding(true)}
          testID="correct-add"
        />
      ) : null}
      <ErrorNote error={act.error} />
      <Btn
        label={t('Save correction')}
        busy={act.busy}
        disabled={!changed}
        onPress={() => (left.length ? void save() : setAsking(true))}
        testID="correct-save"
      />
      <Btn kind="ghost" label={t('Cancel')} onPress={onClose} />
      <PickSheet
        open={adding}
        title={t('Add a product')}
        items={others}
        onPick={(p) => {
          setQty((q) => [...q, { id: p.id, name: p.name, was: 0, n: 1 }]);
          setAdding(false);
        }}
        onClose={() => setAdding(false)}
      />
      <ConfirmSheet
        open={asking}
        danger
        title={t('Cancel this order?')}
        text={t('No products left: this cancels the order. Continue?')}
        ok={t('Cancel the order')}
        no={t('Keep the order')}
        busy={act.busy}
        onConfirm={() => void save()}
        onCancel={() => setAsking(false)}
      />
    </View>
  );
}
