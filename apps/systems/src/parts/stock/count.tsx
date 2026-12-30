import { memo, type ReactElement, useCallback, useMemo, useState } from 'react';
import { FlatList, TextInput, View } from 'react-native';
import {
  Btn,
  C,
  Card,
  ErrorNote,
  face,
  Field,
  good,
  messageOf,
  Muted,
  Notice,
  t,
  Txt,
  useLoad,
} from '@manorg/app-native';
import { submit } from '../../lib/outbox';
import { useOrg } from '../../lib/session';
import type { StockRow } from '../../lib/stock';
import { matchesSearch, scaleItemBarcodes } from '../../shared';
import { Chips } from '../chips';
import { ConfirmSheet } from '../confirm-sheet';
import { DateField } from '../date-field';
import { SearchBox } from '../scan-button';

type Show = 'all' | 'todo' | 'counted' | 'diff';
/** How a shortfall is booked. Left out, the count only corrects stock. */
type Settle = 'waste' | 'sale';
interface Entry {
  counted: string;
  date?: string;
  settle?: Settle;
}
const EMPTY: Entry = { counted: '' };

/**
 * Type what is on the shelf; differences show before saving. Hidden rows keep their numbers and
 * are still saved. An employee's count waits for someone who runs the store.
 */
export function Count({
  stock,
  runs,
  head,
  bottom,
  onDone,
}: {
  stock: StockRow[];
  runs: boolean;
  head: ReactElement;
  bottom: number;
  onDone: () => void;
}) {
  const org = useOrg();
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [where, setWhere] = useState('');
  const [q, setQ] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [cat, setCat] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [said, setSaid] = useState<{ text: string; waits: boolean } | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cats = useLoad<{ items: { id: string; name: string }[] }>('/market/product-categories');

  const put = useCallback(
    (id: string, e: Partial<Entry>) =>
      setEntries((was) => ({ ...was, [id]: { ...EMPTY, ...was[id], ...e } })),
    [],
  );
  const typed = stock.filter((p) => entries[p.productId]?.counted);
  const missing = (p: StockRow) => p.onHand - Number(entries[p.productId]!.counted);
  const diffs = typed.filter((p) => missing(p) !== 0);

  const isShown = (p: StockRow, s: Show) => {
    const v = entries[p.productId]?.counted ?? '';
    if (s === 'todo') return v === '';
    if (s === 'counted') return v !== '';
    if (s === 'diff') return v !== '' && Number(v) !== p.onHand;
    return true;
  };
  const code = q.trim();
  const base = useMemo(() => {
    const scale = code ? scaleItemBarcodes(code) : [];
    return stock.filter(
      (p) =>
        // What the store stopped selling is counted only when searched for.
        (!p.sellingStopped || code !== '' || !!entries[p.productId]?.counted) &&
        (!code ||
          (p.barcodes ?? []).some((b) => b === code || scale.includes(b)) ||
          matchesSearch(code, [p.name, p.productCode])) &&
        (!cat || (cat === 'none' ? !p.categoryId : p.categoryId === cat)),
    );
  }, [stock, code, cat, entries]);
  const rows = base.filter((p) => isShown(p, show));
  const usedCats = (cats.data?.items ?? []).filter((c) => stock.some((p) => p.categoryId === c.id));

  const onScan = (scanned: string) => {
    const want = [scanned, ...scaleItemBarcodes(scanned)];
    const hit = stock.some((p) => (p.barcodes ?? []).some((b) => want.includes(b)));
    setQ(scanned);
    setCat('');
    setShow('all');
    setNote(
      hit ? null : t('No product has barcode {code}. Add it under products.', { code: scanned }),
    );
  };

  const save = async () => {
    if (busy || !typed.length) return;
    setBusy(true);
    setError(null);
    const to = { org: org.organization.id };
    let waits = false;
    // The missing units booked as a write-off or a sale go first, so the count then matches.
    for (const kind of ['waste', 'sale'] as const) {
      const lines = typed.filter((p) => entries[p.productId]!.settle === kind && missing(p) > 0);
      if (!lines.length) continue;
      const r = await submit({
        kind: 'stock',
        move: 'out',
        body: {
          kind,
          lines: lines.map((p) => ({ productId: p.productId, quantity: missing(p) })),
        },
        ...to,
        title: `${kind === 'waste' ? t('Write off') : t('Sold')}: ${t('{n} products', { n: lines.length })}`,
      });
      if (r.kind === 'refused') {
        setBusy(false);
        return setError(messageOf(r.error));
      }
      waits ||= r.kind === 'waiting';
      // Never booked twice if the count below is refused and tried again.
      setEntries((was) => {
        const next = { ...was };
        for (const p of lines) next[p.productId] = { ...next[p.productId]!, settle: undefined };
        return next;
      });
    }
    const r = await submit({
      kind: 'stock',
      move: 'count',
      body: {
        note: where.trim() || undefined,
        lines: typed.map((p) => ({
          productId: p.productId,
          counted: Number(entries[p.productId]!.counted),
          expiresOn: entries[p.productId]!.date || undefined,
        })),
      },
      ...to,
      title: `${t('Log Count')}: ${t('{n} products', { n: typed.length })}`,
    });
    setBusy(false);
    if (r.kind === 'refused') return setError(messageOf(r.error));
    good();
    setAsking(false);
    setEntries({});
    waits ||= r.kind === 'waiting';
    const pending =
      r.kind === 'done' && (r.result as { status?: string } | undefined)?.status === 'pending';
    setSaid({
      waits,
      text: waits
        ? t('No signal: your count waits on this phone and is sent by itself.')
        : pending
          ? t('Sent to an admin to approve. Stock changes once they approve.')
          : t('Saved. Stock now matches your count.'),
    });
    onDone();
  };

  const shows: [Show, string][] = [
    ['all', t('All')],
    ['todo', t('Not counted')],
    ['counted', t('Counted')],
    ['diff', t('Differences')],
  ];
  const sum = `${t('Counted')}: ${typed.length} · ${t('Differences')}: ${diffs.length}`;
  return (
    <View style={{ flex: 1 }} testID="count">
      <FlatList
        data={rows}
        keyExtractor={(p) => p.productId}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        initialNumToRender={12}
        contentContainerStyle={{ padding: 14, gap: 8, paddingBottom: bottom + 86 }}
        ListHeaderComponent={
          <View style={{ gap: 12, paddingBottom: 4 }}>
            {head}
            {said ? <Notice kind={said.waits ? 'info' : 'ok'}>{said.text}</Notice> : null}
            <SearchBox
              value={q}
              onChange={(v) => {
                setQ(v);
                setNote(null);
              }}
              onScan={onScan}
              placeholder={t('Search name, code or barcode')}
              label={t('Search what to count')}
              testID="count-search"
            />
            {note ? <Notice>{note}</Notice> : null}
            <Chips
              slide
              items={shows.map(([id, label]) => ({
                id,
                label: `${label} ${base.filter((p) => isShown(p, id)).length}`,
                testID: `count-show-${id}`,
              }))}
              on={[show]}
              onPress={(id) => setShow(id as Show)}
            />
            {usedCats.length ? (
              <Chips
                slide
                items={[
                  { id: '', label: t('All categories') },
                  ...usedCats.map((c) => ({ id: c.id, label: c.name })),
                  ...(stock.some((p) => !p.categoryId)
                    ? [{ id: 'none', label: t('No category') }]
                    : []),
                ]}
                on={[cat]}
                onPress={(id) => setCat((was) => (was === id ? '' : id))}
              />
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <CountRow p={item} entry={entries[item.productId] ?? EMPTY} onPut={put} />
        )}
        ListEmptyComponent={
          <Muted center style={{ padding: 24 }}>
            {show === 'todo' && !code && !cat
              ? t('Everything is counted.')
              : t('Nothing matches. Clear the search or pick another filter.')}
          </Muted>
        }
      />
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: bottom - 14,
          paddingHorizontal: 14,
        }}
        pointerEvents="box-none"
      >
        {typed.length ? (
          <Btn
            label={`${runs ? t('Save count') : t('Send count')} · ${typed.length}`}
            onPress={() => {
              setError(null);
              setAsking(true);
            }}
            testID="count-save"
          />
        ) : null}
      </View>
      <ConfirmSheet
        open={asking}
        title={runs ? t('Save count') : t('Send count')}
        text={sum}
        busy={busy}
        error={error}
        onConfirm={() => void save()}
        onCancel={() => setAsking(false)}
      >
        <Field
          label={t('Where')}
          value={where}
          onChangeText={setWhere}
          placeholder={t('Where are you counting? e.g. aisle 3')}
          maxLength={200}
        />
      </ConfirmSheet>
      <ErrorNote error={asking ? null : error} />
    </View>
  );
}

const CountRow = memo(function CountRow({
  p,
  entry,
  onPut,
}: {
  p: StockRow;
  entry: Entry;
  onPut: (id: string, e: Partial<Entry>) => void;
}) {
  const diff = entry.counted === '' ? 0 : Number(entry.counted) - p.onHand;
  return (
    <Card style={{ paddingVertical: 10 }} testID="count-row">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Txt w={700}>{p.name}</Txt>
          <Muted>
            {t('App shows')} {p.onHand}
            {diff ? (
              <Txt size={13} w={700} color={C.red}>
                {' '}
                {t('· difference')} {diff > 0 ? `+${diff}` : diff}
              </Txt>
            ) : null}
          </Muted>
        </View>
        <TextInput
          testID="count-input"
          accessibilityLabel={`${t('Counted')}: ${p.name}`}
          value={entry.counted}
          onChangeText={(v) =>
            onPut(p.productId, { counted: v.replace(/\D/g, '').slice(0, 6), settle: undefined })
          }
          keyboardType="number-pad"
          selectTextOnFocus
          maxFontSizeMultiplier={1.3}
          style={[
            face(800),
            {
              width: 84,
              height: 48,
              textAlign: 'center',
              fontSize: 18,
              color: C.ink,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: C.fieldLine,
              backgroundColor: C.paper,
            },
          ]}
        />
      </View>
      {entry.counted !== '' ? (
        <DateField
          label={t('Expiry date (optional)')}
          value={entry.date ?? ''}
          onChange={(date) => onPut(p.productId, { date })}
        />
      ) : null}
      {diff < 0 ? (
        <>
          <Muted>{t('{n} missing:', { n: -diff })}</Muted>
          <Chips
            items={[
              { id: 'waste', label: t('Write off'), testID: 'count-settle-waste' },
              { id: 'sale', label: t('Sold'), testID: 'count-settle-sale' },
            ]}
            on={entry.settle ? [entry.settle] : []}
            onPress={(id) =>
              onPut(p.productId, { settle: entry.settle === id ? undefined : (id as Settle) })
            }
          />
          <Muted>
            {entry.settle === 'waste'
              ? t('{n} will be written off as a loss.', { n: -diff })
              : entry.settle === 'sale'
                ? t('{n} will be recorded as sold.', { n: -diff })
                : t('Not booked: the count only corrects stock.')}
          </Muted>
        </>
      ) : null}
    </Card>
  );
});
