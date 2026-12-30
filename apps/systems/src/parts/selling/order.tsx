import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  api,
  Btn,
  C,
  Card,
  count,
  ErrorNote,
  getLocale,
  good,
  H1,
  Icon,
  type IconName,
  LinkBtn,
  Muted,
  Notice,
  Pill,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
  won,
} from '@manorg/app-native';
import { recentDay } from '../../lib/days';
import { runsIt } from '../../lib/menu';
import { useOpen } from '../../lib/open';
import { shareFile } from '../../lib/save-file';
import { completeDelivery } from '../../lib/seller';
import { useOrg } from '../../lib/session';
import {
  delivered,
  nextStep,
  ORDER_STEPS,
  type PickItem,
  reached,
  type SellerOrder,
  sellerStage,
} from '../../shared';
import { ConfirmSheet } from '../confirm-sheet';
import { DeliveryCorrection } from '../invoices/corrections';
import { Confirm, Deliver } from './amounts';
import { Handling } from './handling';
import { Products } from './products';

type View_ = 'pick' | 'confirm' | 'deliver';

/**
 * Everything about one store's order: where it is, one big button for the next step, the other
 * tools as equal tiles, the products, and who delivers it when.
 */
export function OrderCard({
  o,
  reload,
  set,
  storeLink,
}: {
  o: SellerOrder;
  reload: () => void;
  set: (o: SellerOrder) => void;
  /** On the order's own page the store's name opens the store's page. */
  storeLink?: boolean;
}) {
  const go = useOpen();
  const runs = runsIt(useOrg());
  const [label, tone] = sellerStage(o);
  const done = delivered(o);
  const open = o.status === 'placed' && !done;
  const next = nextStep(o);
  const [view, setView] = useState<View_ | null>(null);
  const [asking, setAsking] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const act = useAction();
  const file = useAction();
  const pick = useLoad<{ items: PickItem[] }>(`/orders/${o.id}/pick-list`);
  const { reload: readPicks } = pick;
  const seen = useRef(o.version);
  useEffect(() => {
    if (seen.current === o.version) return;
    seen.current = o.version;
    void readPicks();
  }, [o.version, readPicks]);
  const start = () =>
    act.run(async () => {
      set(await api.post<SellerOrder>(`/orders/${o.id}/process`));
      good();
    });
  const complete = async () => {
    const ok = await act.run(async () => {
      await completeDelivery(o, (l) => l.quantity);
      return true;
    });
    if (!ok) return;
    good();
    setAsking(false);
    reload();
  };
  const invoice = () =>
    file.run(async () => {
      const lang = getLocale();
      const pdf = await api.get<Uint8Array>(
        done && o.delivery
          ? `/finance/deliveries/${o.delivery.id}/invoice.pdf?lang=${lang}`
          : `/orders/${o.id}/invoice.pdf?lang=${lang}`,
        { bytes: true },
      );
      await shareFile(
        `${done ? 'INV' : 'ORD'}-${o.deliveryDate.replaceAll('-', '')}-${o.contractor.name}.pdf`,
        'application/pdf',
        pdf,
      );
    });
  const toggle = (v: View_) => setView(view === v ? null : v);
  const saved = () => {
    good();
    setView(null);
    reload();
  };
  const pieces = o.lines.reduce((n, l) => n + l.quantity, 0);
  const boxes = (pick.data?.items ?? []).reduce((n, i) => n + (i.boxes ?? 0), 0);
  const when =
    o.expectedTime ?? (o.approxTime ? `${o.approxTime.start}–${o.approxTime.end}` : null);
  const facts = [
    count(o.lines.length, 'product'),
    count(pieces, 'piece'),
    boxes ? (boxes === 1 ? t('{n} box', { n: boxes }) : t('{n} boxes', { n: boxes })) : null,
    o.value
      ? o.value.kind === 'estimate'
        ? t('{amount} estimate', { amount: won(o.value.amount) })
        : t('{amount} delivered', { amount: won(o.value.amount) })
      : null,
  ].filter(Boolean);
  return (
    <>
      <Card testID="order-card">
        <Row between style={{ alignItems: 'flex-start' }}>
          <Pressable
            style={{ flex: 1 }}
            disabled={!storeLink}
            accessibilityRole={storeLink ? 'link' : 'header'}
            onPress={() => go(`/app/customers/${o.contractor.id}`)}
          >
            <H1 style={storeLink ? { color: C.main } : null}>{o.contractor.name}</H1>
            <Muted>
              {[t('Delivery {deliveryDate}', { deliveryDate: recentDay(o.deliveryDate) }), when]
                .filter(Boolean)
                .join(' · ')}
            </Muted>
          </Pressable>
          <Pill kind={tone || 'grey'} label={t(label)} />
        </Row>
        {o.status === 'placed' ? <Steps at={reached(o)} /> : null}
        <Txt size={14}>{facts.join(' · ')}</Txt>
        {o.sellerNote ? <Notice>{`${t('Your note')}: ${o.sellerNote}`}</Notice> : null}
        {next === 'process' ? (
          <Btn
            label={t('Start processing')}
            busy={act.busy}
            onPress={() => void start()}
            testID="order-next"
          />
        ) : null}
        {next === 'confirm' ? (
          <Btn
            label={t('Check and confirm')}
            kind={view === 'confirm' ? 'ghost' : 'primary'}
            onPress={() => toggle('confirm')}
            testID="order-next"
          />
        ) : null}
        {next === 'complete' && view !== 'deliver' ? (
          <Btn
            label={t('Complete the Delivery')}
            onPress={() => setAsking(true)}
            testID="complete-delivery"
          />
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Tool
            icon="orders"
            label={t('Pick list')}
            on={view === 'pick'}
            onPress={() => toggle('pick')}
            testID="pick-open"
          />
          <Tool
            icon="doc"
            label={done ? t('Invoice') : t('Invoice (estimate)')}
            disabled={file.busy}
            onPress={() => void invoice()}
            testID="order-invoice"
          />
          {open ? (
            <Tool
              icon="truck"
              label={t('Record delivery')}
              on={view === 'deliver'}
              onPress={() => toggle('deliver')}
              testID="deliver-open"
            />
          ) : null}
          {next === 'process' ? (
            <Tool
              icon="check"
              label={t('Check and confirm')}
              on={view === 'confirm'}
              onPress={() => toggle('confirm')}
            />
          ) : null}
        </View>
        {next === 'confirm' && view === null ? (
          <Btn
            kind="ghost"
            label={t('Complete the Delivery')}
            onPress={() => setAsking(true)}
            testID="complete-delivery"
          />
        ) : null}
        <ErrorNote error={file.error ?? (asking ? null : act.error)} />
        {view === 'confirm' ? <Confirm key={o.version} o={o} onDone={saved} /> : null}
        {view === 'deliver' ? <Deliver key={o.version} o={o} onDone={saved} /> : null}
        {done && o.status === 'placed' && o.delivery && runs ? (
          correcting ? (
            <DeliveryCorrection
              id={o.delivery.id}
              date={o.deliveryDate}
              onDone={() => {
                setCorrecting(false);
                reload();
              }}
            />
          ) : (
            <LinkBtn
              label={t('Ask for a correction')}
              onPress={() => setCorrecting(true)}
              testID="ask-correction-open"
            />
          )
        ) : null}
      </Card>
      {view === 'confirm' || view === 'deliver' ? null : (
        <Products o={o} items={pick.data?.items ?? null} picking={view === 'pick'} />
      )}
      {open ? <Handling key={o.version} o={o} onSaved={set} /> : null}
      <ConfirmSheet
        open={asking}
        title={t('Have you completed the delivery?')}
        text={t(
          '{name} gets every product as ordered. To change an amount, choose No and use Record delivery.',
          { name: o.contractor.name },
        )}
        ok={t('Yes')}
        no={t('No')}
        busy={act.busy}
        error={act.error}
        onConfirm={() => void complete()}
        onCancel={() => {
          act.setError(null);
          setAsking(false);
        }}
      />
    </>
  );
}

/** Placed, Processing, Confirmed, Delivered: steps already done are ticked. */
function Steps({ at }: { at: number }) {
  return (
    <View
      testID="order-steps"
      accessible
      accessibilityLabel={`${t('Order progress')}: ${t(ORDER_STEPS[at]!)}`}
      style={{ flexDirection: 'row' }}
    >
      {ORDER_STEPS.map((s, i) => {
        const on = i <= at;
        return (
          <View key={s} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
            {i ? (
              <View
                style={{
                  position: 'absolute',
                  top: 12,
                  left: '-50%',
                  right: '50%',
                  marginHorizontal: 14,
                  height: 3,
                  backgroundColor: on ? C.ok : C.line,
                }}
              />
            ) : null}
            <View
              style={{
                width: 27,
                height: 27,
                borderRadius: 14,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: on ? C.ok : C.card,
                borderWidth: 2,
                borderColor: on ? C.ok : i === at + 1 ? C.main : C.fieldLine,
              }}
            >
              {on ? (
                <Icon name="check" size={15} color={C.card} />
              ) : (
                <Txt size={12} w={700} color={i === at + 1 ? C.main : C.muted}>
                  {i + 1}
                </Txt>
              )}
            </View>
            <Txt
              size={11}
              w={on ? 700 : 500}
              color={on ? C.ink : C.muted}
              center
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.1}
            >
              {t(s)}
            </Txt>
          </View>
        );
      })}
    </View>
  );
}

function Tool({
  icon,
  label,
  on,
  disabled,
  onPress,
  testID,
}: {
  icon: IconName;
  label: string;
  on?: boolean;
  disabled?: boolean;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        flexGrow: 1,
        flexBasis: '45%',
        minHeight: 48,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 3,
        paddingHorizontal: 6,
        paddingVertical: 6,
        borderRadius: 14,
        borderWidth: 1.5,
        borderColor: on ? C.main : 'transparent',
        backgroundColor: C.mainSoft,
        opacity: disabled ? 0.6 : 1,
      }}
    >
      <Icon name={icon} size={18} color={C.main} />
      <Txt size={13} w={700} color={C.main} center>
        {label}
      </Txt>
    </Pressable>
  );
}
