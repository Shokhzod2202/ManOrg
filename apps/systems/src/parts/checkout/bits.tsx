import { type ReactNode, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import {
  Btn,
  C,
  Card,
  Field,
  H2,
  Icon,
  IconBtn,
  LinkBtn,
  Muted,
  Pill,
  Row,
  Sheet,
  t,
  Thumb,
  Txt,
  won,
} from '@manorg/app-native';
import { CallClient } from '../../lib/clients';
import { dayText, seoulDate } from '../../lib/days';
import { type Line, type Proof, shiftDay } from '../../shared';
import { DateField } from '../date-field';
import { Viewer } from '../pictures';

/** Who paid, for what, and how much: the top of every payment. */
export function PayHead({
  client,
  sub,
  amount,
}: {
  client?: { userId: string; name: string; staff?: boolean };
  sub: string;
  amount: number;
}) {
  return (
    <Row between style={{ alignItems: 'flex-start' }}>
      <View style={{ flex: 1, gap: 2, alignItems: 'flex-start' }}>
        <Txt w={700} size={16}>
          {client?.name}
        </Txt>
        {client?.staff ? <Pill kind="warn" label={t('Staff of this store')} /> : null}
        <Muted>{sub}</Muted>
        <CallClient userId={client?.userId} />
      </View>
      <Txt w={800} size={20} testID="amount">
        {won(amount)}
      </Txt>
    </Row>
  );
}

/** A small label and what to look for in the bank app. */
export function Told({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Row
      between
      style={{ backgroundColor: C.mainSoft, borderRadius: 12, padding: 10, paddingHorizontal: 12 }}
    >
      <Muted>{label}</Muted>
      <Txt w={700} style={{ flexShrink: 1, textAlign: 'right' }}>
        {children}
      </Txt>
    </Row>
  );
}

export const Sender = ({ name }: { name?: string | null }) =>
  name ? <Told label={t('Sent from')}>{name}</Told> : null;

/** What did not fit when the bank's message was compared with the order. */
export function Flags({
  sms,
  nameDiffers,
  amountDiffers,
  paid,
  total,
}: {
  sms?: boolean;
  nameDiffers?: boolean;
  amountDiffers?: boolean;
  paid?: number | null;
  total: number;
}) {
  if (!sms && !nameDiffers && !amountDiffers) return null;
  return (
    <Row wrap gap={6}>
      {sms ? <Pill kind="warn" label={t('SMS received')} /> : null}
      {nameDiffers ? <Pill kind="warn" label={t('Name differs')} /> : null}
      {amountDiffers ? <Pill kind="warn" label={t('Amount differs')} /> : null}
      {amountDiffers && paid != null ? (
        <Muted>{t('Deposit {paid} · order {total}', { paid: won(paid), total: won(total) })}</Muted>
      ) : null}
    </Row>
  );
}

/** The client's screenshot beside the amount, to compare with the bank app. A tap opens it. */
export function ProofView({ proof }: { proof?: Proof | null }) {
  const [viewing, setViewing] = useState(false);
  if (!proof)
    return <Muted>{t('No screenshot: this transfer is checked by name and amount.')}</Muted>;
  const pdf = proof.type === 'application/pdf';
  return (
    <>
      <Pressable
        testID="transfer-proof"
        accessibilityRole="button"
        accessibilityLabel={t('Transfer screenshot')}
        onPress={() => (pdf ? void Linking.openURL(proof.url) : setViewing(true))}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }}
      >
        {pdf ? (
          <Row style={{ width: 52, height: 52, justifyContent: 'center' }}>
            <Icon name="doc" color={C.main} size={28} />
          </Row>
        ) : (
          <Thumb url={proof.url} />
        )}
        <View style={{ flex: 1 }}>
          <Txt w={700}>{t('Transfer screenshot')}</Txt>
          <Muted>{t('Tap to see it full size')}</Muted>
        </View>
      </Pressable>
      {viewing ? (
        <Viewer
          urls={[proof.url]}
          name={t('Transfer screenshot')}
          onClose={() => setViewing(false)}
        />
      ) : null}
    </>
  );
}

export const Lines = ({ lines }: { lines: Line[] }) => (
  <View style={{ gap: 4 }}>
    {lines.map((l) => (
      <Row key={l.id} between>
        <Txt size={14} style={{ flex: 1 }}>
          {l.quantity} × {l.name}
          {l.scaleLabel ? ` · ${t('scale label')}` : ''}
        </Txt>
        <Txt size={14}>{won(l.lineTotal)}</Txt>
      </Row>
    ))}
  </View>
);

/** A short reason before something is turned down, held or paid back. */
export function Why({
  placeholder,
  ok,
  danger,
  busy,
  onOk,
  onBack,
  testID,
}: {
  placeholder: string;
  ok: string;
  danger?: boolean;
  busy: boolean;
  onOk: (reason: string) => void;
  onBack?: () => void;
  testID?: string;
}) {
  const [text, setText] = useState('');
  return (
    <View style={{ gap: 10 }}>
      <Field
        label={t('Reason')}
        value={text}
        onChangeText={setText}
        placeholder={placeholder}
        maxLength={300}
        autoFocus={Boolean(onBack)}
        testID={testID}
      />
      <Row>
        {onBack ? (
          <Btn style={{ flex: 1 }} kind="ghost" label={t('Back')} onPress={onBack} />
        ) : null}
        <Btn
          style={{ flex: 1 }}
          kind={danger ? 'danger' : 'primary'}
          label={ok}
          busy={busy}
          disabled={!text.trim()}
          onPress={() => onOk(text.trim())}
          testID={testID ? `${testID}-ok` : undefined}
        />
      </Row>
    </View>
  );
}

/** Earlier and later around what is shown; the middle can open a calendar. */
export function Stepper({
  text,
  onBack,
  onNext,
  onPick,
}: {
  text: string;
  /** Left out when there is nothing earlier. */
  onBack?: () => void;
  /** Left out when what is shown is the latest. */
  onNext?: () => void;
  onPick?: () => void;
}) {
  return (
    <Row between>
      <IconBtn
        name="back"
        label={t('Earlier')}
        disabled={!onBack}
        onPress={() => onBack?.()}
        testID="day-back"
      />
      <Pressable
        testID="day-pick"
        accessibilityRole={onPick ? 'button' : 'text'}
        disabled={!onPick}
        onPress={onPick}
        style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
      >
        <Txt w={700} color={onPick ? C.main : C.ink}>
          {text}
        </Txt>
      </Pressable>
      <IconBtn
        name="right"
        label={t('Later')}
        disabled={!onNext}
        onPress={() => onNext?.()}
        testID="day-next"
      />
    </Row>
  );
}

/** One day at a time, with the calendar behind the date and a way back to today. */
export function DayNav({
  day,
  onDay,
  ahead,
  near,
}: {
  day: string;
  onDay: (d: string) => void;
  /** The nearest days with something in them; the arrows go there instead of a day on. */
  near?: { prev?: string | null; next?: string | null };
  /** Days to come can be chosen too, for what is planned. */
  ahead?: boolean;
}) {
  const [picking, setPicking] = useState(false);
  const today = seoulDate();
  const back = near ? near.prev : shiftDay(day, -1);
  const next = near ? near.next : ahead || day < today ? shiftDay(day, 1) : null;
  return (
    <>
      <Stepper
        text={day === today ? `${t('Today')} · ${dayText(day)}` : dayText(day)}
        onBack={back ? () => onDay(back) : undefined}
        onNext={next ? () => onDay(next) : undefined}
        onPick={() => setPicking(true)}
      />
      {day !== today ? <LinkBtn label={t('Back to today')} onPress={() => onDay(today)} /> : null}
      <Sheet open={picking} onClose={() => setPicking(false)}>
        <H2>{t('Day')}</H2>
        <DateField
          label={t('Day')}
          value={day}
          onChange={(d) => d && (ahead || d <= today) && onDay(d)}
        />
        <Btn label={t('Done')} onPress={() => setPicking(false)} />
      </Sheet>
    </>
  );
}

/** Two or four numbers side by side, on two lines where they do not fit. */
export const Sums = ({ items, testID }: { items: [string, string][]; testID?: string }) => (
  <Card testID={testID} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 0 }}>
    {items.map(([n, label]) => (
      <View key={label} style={{ width: '50%', paddingRight: 8 }}>
        <Txt w={800} size={18} numberOfLines={1} adjustsFontSizeToFit>
          {n}
        </Txt>
        <Muted>{label}</Muted>
      </View>
    ))}
  </Card>
);
