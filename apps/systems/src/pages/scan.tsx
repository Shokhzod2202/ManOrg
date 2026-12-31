import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type ScrollViewInstance, View } from 'react-native';
import {
  api,
  ApiError,
  bad,
  Btn,
  Card,
  ErrorNote,
  H1,
  H2,
  messageOf,
  Muted,
  Notice,
  Page,
  Row,
  SavedNote,
  Scanner,
  t,
  useLoad,
  won,
} from '@manorg/app-native';
import { runsIt } from '../lib/menu';
import { useOpen } from '../lib/open';
import { useWaiting, workSent } from '../lib/outbox';
import { useOrg } from '../lib/session';
import { findOnShelf, onShelf, useShelf } from '../lib/shelf';
import type { Move, StockRow } from '../lib/stock';
import { MoveButtons, MoveForm } from '../parts/move-form';
import { OfferSheet } from '../parts/offer-sheet';
import { isPass, type PassCheck, PassResult } from '../parts/pass-result';
import { Batches, HalalPill, NeedsCount } from '../parts/stock-bits';
import { parseScaleBarcode, type ScaleLabel } from '../shared';
import type { PageProps } from './props';

interface Hit {
  id: string;
  name: string;
  productCode: string | null;
  halalStatus: string;
  price: number | null;
  units: number;
  scale: ScaleLabel | null;
}
interface Found {
  unitsPerScan: number;
  scale?: ScaleLabel | null;
  product: {
    id: string;
    name: string;
    productCode?: string | null;
    halalStatus: string;
    anchorPrice: number | null;
  };
}

/**
 * Read a barcode, then do what fits the item. The phone knows the items, so the answer is there at
 * once and also without a signal; the server is asked at the same time and has the last word.
 */
export function Scan({ bottom, inTab }: PageProps) {
  const org = useOrg();
  const open = useOpen();
  const shelf = useShelf();
  const stock = useLoad<{ items: StockRow[] }>('/market/stock');
  const waiting = useWaiting();
  const [hit, setHit] = useState<Hit | null>(null);
  const [unknown, setUnknown] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [move, setMove] = useState<Move | null>(null);
  const [done, setDone] = useState<{ text: string; waits: boolean } | null>(null);
  const [pass, setPass] = useState<PassCheck | null>(null);
  const [ordering, setOrdering] = useState(false);
  const turn = useRef(0);
  const list = useRef<ScrollViewInstance>(null);
  const runs = runsIt(org);
  const store = org.organization.type === 'contractor';

  const reload = stock.reload;
  useEffect(
    () =>
      workSent.on((w) => {
        if (w.kind === 'stock') void reload();
      }),
    [reload],
  );
  const rows = useMemo(
    () => new Map((stock.data?.items ?? []).map((r) => [r.productId, r])),
    [stock.data],
  );
  const row = hit ? (rows.get(hit.id) ?? null) : null;

  const onCode = useCallback(
    async (code: string) => {
      const mine = ++turn.current;
      const late = () => mine !== turn.current;
      setHit(null);
      setUnknown(null);
      setMove(null);
      setDone(null);
      setError(null);
      setOrdering(false);
      if (isPass(code)) {
        try {
          const r = await api.post<PassCheck>('/checkout/passes/check', { code });
          if (!late()) setPass(r);
        } catch (e) {
          if (late()) return;
          bad();
          setError(messageOf(e));
        }
        return;
      }
      const scale = parseScaleBarcode(code);
      const kept = findOnShelf(shelf, code);
      if (kept)
        setHit({
          id: kept.item.id,
          name: kept.item.name,
          productCode: kept.item.productCode,
          halalStatus: kept.item.halalStatus,
          price: kept.item.price,
          units: kept.units,
          scale,
        });
      try {
        const f = await api.get<Found>(`/market/barcodes/${encodeURIComponent(code)}`);
        if (late()) return;
        setHit({
          id: f.product.id,
          name: f.product.name,
          productCode: f.product.productCode ?? null,
          halalStatus: f.product.halalStatus,
          price: f.product.anchorPrice,
          units: f.unitsPerScan,
          scale: f.scale ?? scale,
        });
        void reload();
      } catch (e) {
        if (late()) return;
        if (e instanceof ApiError && e.status === 404 && e.code === 'NOT_FOUND') {
          setHit(null);
          setUnknown(code);
          bad();
        } else if (!kept) {
          bad();
          setError(messageOf(e));
        }
      }
    },
    [shelf, reload],
  );

  const unknownScale = unknown ? parseScaleBarcode(unknown) : null;
  const held = hit
    ? waiting.filter((j) => j.body.kind === 'stock' && JSON.stringify(j.body.body).includes(hit.id))
        .length
    : 0;

  return (
    <>
      <Page bottom={bottom} testID="scan" scrollRef={list}>
        {inTab ? <H1>{t('Scan')}</H1> : null}
        <Scanner onCode={(c) => void onCode(c)} known={(c) => onShelf(shelf, c)} />
        {done ? <Notice kind={done.waits ? 'info' : 'ok'}>{done.text}</Notice> : null}
        <ErrorNote error={error} />
        {unknown ? (
          <Card testID="scan-unknown">
            <H2>
              {unknownScale
                ? t('Scale label: item {code} · {price}.', {
                    code: unknownScale.itemCode,
                    price: won(unknownScale.price),
                  })
                : t('No item has barcode {unknown}.', { unknown })}
            </H2>
            <Muted>
              {unknownScale
                ? t(
                    'No item has item code {code} yet. Save {code} as its barcode, as on the POS.',
                    { code: unknownScale.itemCode },
                  )
                : t('Check that it matches the digits printed under the bars. If not, scan again.')}
            </Muted>
            {runs ? (
              <Btn
                kind="ghost"
                label={t('Add it as a new item')}
                onPress={() =>
                  open(
                    `/app/products?barcode=${encodeURIComponent(unknownScale?.itemCode ?? unknown)}`,
                  )
                }
                testID="add-scanned"
              />
            ) : (
              <Muted>{t('Ask an admin to add it.')}</Muted>
            )}
          </Card>
        ) : null}
        {hit ? (
          <Card testID="scan-result">
            <Row between style={{ alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <H2>{hit.name}</H2>
                <Muted testID="scan-stock">
                  {[
                    hit.productCode,
                    row ? t('{onHand} on hand', { onHand: row.onHand }) : t('Not in stock yet'),
                    store && hit.price != null ? won(hit.price) : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Muted>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 6 }}>
                <HalalPill status={hit.halalStatus} />
                {row?.needsCount ? <NeedsCount /> : null}
              </View>
            </Row>
            <SavedNote at={stock.savedAt} />
            {held ? (
              <Notice testID="scan-held">
                {t('Changes of this item wait to be sent; they are not in the number above yet.')}
              </Notice>
            ) : null}
            {hit.scale ? (
              <Notice testID="scale-price">
                {t('Scale label · this pack {price}', { price: won(hit.scale.price) })}
              </Notice>
            ) : null}
            <MoveButtons
              move={move}
              onMove={(m) => {
                setMove(m);
                setDone(null);
                // The form opens under the buttons: bring it above the tab bar.
                setTimeout(() => list.current?.scrollToEnd({ animated: true }), 60);
              }}
            />
            {runs && store ? (
              <Btn
                kind="ghost"
                icon="truckOpen"
                label={t('Order')}
                onPress={() => setOrdering(true)}
                testID="scan-order-open"
              />
            ) : null}
            {move ? (
              <MoveForm
                key={`${hit.id}:${move}`}
                move={move}
                item={hit}
                stock={row}
                units={hit.units}
                salePrice={hit.scale?.price}
                onSaved={(text, waits) => {
                  setDone({ text, waits });
                  setMove(null);
                  list.current?.scrollTo({ y: 0, animated: true });
                }}
              />
            ) : null}
            {row?.lots.length ? <Batches lots={row.lots} /> : null}
          </Card>
        ) : null}
      </Page>
      <OfferSheet
        item={ordering && hit ? hit : null}
        onClose={() => setOrdering(false)}
        onAdded={() => void reload()}
      />
      {pass ? <PassResult result={pass} onClose={() => setPass(null)} /> : null}
    </>
  );
}
