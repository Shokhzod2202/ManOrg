import { useState } from 'react';
import { View } from 'react-native';
import {
  Btn,
  Card,
  Field,
  good,
  Loaded,
  messageOf,
  Muted,
  Pill,
  Row,
  t,
  Txt,
} from '@manorg/app-native';
import type { LoadState } from '@manorg/app-native';
import { submit } from '../../lib/outbox';
import { useOrg } from '../../lib/session';
import { batchLine, daysLeftLabel } from '../../lib/stock-words';
import { ConfirmSheet } from '../confirm-sheet';
import { FixExpiry } from './fix-expiry';

interface NearLot {
  lotId: string;
  product: { id: string; name: string };
  location: { name: string };
  quantity: number;
  expiresOn: string;
  daysLeft: number;
  expired: boolean;
}
export interface NearList {
  windowDays: number;
  items: NearLot[];
}

/** Batches that expire soon, soonest first, and those that already did. */
export function NearExpiry({
  state,
  onHand,
  onDone,
}: {
  state: LoadState<NearList>;
  onHand: (productId: string) => number | undefined;
  onDone: () => void;
}) {
  const org = useOrg();
  const [qty, setQty] = useState<Record<string, string>>({});
  const [ask, setAsk] = useState<{ lot: NearLot; take: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valueOf = (l: NearLot) => qty[l.lotId] ?? String(l.quantity);
  const takeOf = (l: NearLot) => {
    const n = Number(valueOf(l));
    return Number.isInteger(n) && n >= 1 && n <= l.quantity ? n : null;
  };
  const writeOff = async () => {
    if (!ask || busy) return;
    const { lot, take } = ask;
    setBusy(true);
    const r = await submit({
      kind: 'stock',
      move: 'out',
      body: {
        kind: 'waste',
        reason: lot.expired ? t('Expired') : t('Near expiry'),
        lines: [{ productId: lot.product.id, quantity: take, lotId: lot.lotId }],
      },
      org: org.organization.id,
      title: `${t('Write off')}: ${take} × ${lot.product.name}`,
    });
    setBusy(false);
    if (r.kind === 'refused') return setError(messageOf(r.error));
    good();
    setAsk(null);
    setQty(({ [lot.lotId]: _gone, ...rest }) => rest);
    onDone();
  };
  const left = ask ? (onHand(ask.lot.product.id) ?? ask.lot.quantity) - ask.take : 0;
  return (
    <>
      <Loaded
        state={state}
        isEmpty={(d) => !d.items.length}
        empty={t('Nothing expires within {n} days.', { n: state.data?.windowDays ?? 7 })}
      >
        {(d) => (
          <>
            <Muted>{t('Within {n} days', { n: d.windowDays })}</Muted>
            {d.items.map((l) => {
              const take = takeOf(l);
              return (
                <Card key={l.lotId} testID={`near-lot-${l.lotId}`}>
                  <Row between style={{ alignItems: 'flex-start' }}>
                    <Txt w={700} style={{ flex: 1 }}>
                      {l.product.name}
                    </Txt>
                    <Pill
                      kind={l.expired ? 'bad' : l.daysLeft <= 3 ? 'warn' : 'grey'}
                      label={daysLeftLabel(l.daysLeft)}
                    />
                  </Row>
                  <Muted>
                    {batchLine(l.expiresOn, l.expired)} ·{' '}
                    {t('{quantity} left · {name}', {
                      quantity: l.quantity,
                      name: l.location.name,
                    })}
                  </Muted>
                  <Row style={{ alignItems: 'flex-end' }}>
                    <View style={{ width: 92 }}>
                      <Field
                        label={t('Quantity')}
                        accessibilityLabel={t('How many to write off')}
                        value={valueOf(l)}
                        onChangeText={(v) =>
                          setQty((q) => ({ ...q, [l.lotId]: v.replace(/\D/g, '').slice(0, 6) }))
                        }
                        keyboardType="number-pad"
                        selectTextOnFocus
                      />
                    </View>
                    <Btn
                      kind="ghost"
                      label={t('Write off')}
                      disabled={take === null}
                      style={{ flex: 1 }}
                      testID={`write-off-${l.lotId}`}
                      onPress={() => {
                        setError(null);
                        if (take !== null) setAsk({ lot: l, take });
                      }}
                    />
                  </Row>
                  <FixExpiry lotId={l.lotId} expiresOn={l.expiresOn} onDone={onDone} />
                </Card>
              );
            })}
          </>
        )}
      </Loaded>
      <ConfirmSheet
        open={ask !== null}
        title={t('Write off')}
        text={
          ask
            ? t('{action}: removes {removes} → {left}', {
                action: t('Write off'),
                removes: ask.take,
                left,
              })
            : ''
        }
        detail={
          ask
            ? `${ask.lot.product.name}. ${batchLine(ask.lot.expiresOn, ask.lot.expired)}`
            : undefined
        }
        ok={t('Write off')}
        busy={busy}
        error={error}
        onConfirm={() => void writeOff()}
        onCancel={() => setAsk(null)}
      />
    </>
  );
}
