import { useEffect, useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  Card,
  ErrorNote,
  Field,
  good,
  H2,
  Muted,
  Notice,
  Pill,
  Row,
  Sheet,
  t,
  Txt,
  useAction,
  useLoad,
} from '@manorg/app-native';
import { seoulDate, seoulTime } from '../../lib/days';
import { punchTimes } from '../../lib/shift-text';
import { dayLabel } from '../../lib/suppliers';
import { type Correction, requestTimes, type ShiftBoard } from '../../shared';
import { DateField } from '../date-field';
import { TimeField } from '../time-field';

const WAITING = '/punch-change-requests?status=pending';

/** Admins: the corrections people asked for. Nothing shows when none wait. */
export function CorrectionsWaiting({ onDecided }: { onDecided: () => void }) {
  const list = useLoad<{ items: Correction[] }>(WAITING);
  const act = useAction();
  const [deciding, setDeciding] = useState<string | null>(null);
  if (!list.data?.items.length) return null;
  const decide = async (id: string, decision: 'approve' | 'reject') => {
    setDeciding(`${id} ${decision}`);
    const ok = await act.run(async () => {
      await api.post(`/punch-change-requests/${id}/decision`, { decision });
      return true;
    });
    setDeciding(null);
    if (ok) {
      good();
      onDecided();
    }
    void list.reload();
  };
  return (
    <Card testID="corrections">
      <H2>{t('Shift corrections to decide')}</H2>
      <ErrorNote error={act.error} />
      {list.data.items.map((r) => (
        <View key={r.id} testID="correction" style={{ gap: 6 }}>
          <Txt w={700}>
            {r.employee.name} · {dayLabel(r.shiftDate)}
          </Txt>
          <Txt>
            {punchTimes(r.original.start, r.original.end)} →{' '}
            <Txt w={800}>{punchTimes(r.requested.start, r.requested.end)}</Txt>
          </Txt>
          {r.reason ? <Muted>“{r.reason}”</Muted> : null}
          <Row>
            <Btn
              kind="ghost"
              label={t('Reject')}
              style={{ flex: 1 }}
              disabled={act.busy}
              busy={deciding === `${r.id} reject`}
              onPress={() => void decide(r.id, 'reject')}
              testID="correction-reject"
            />
            <Btn
              label={t('Approve')}
              style={{ flex: 1 }}
              disabled={act.busy}
              busy={deciding === `${r.id} approve`}
              onPress={() => void decide(r.id, 'approve')}
              testID="correction-approve"
            />
          </Row>
        </View>
      ))}
    </Card>
  );
}

/** Staff and Managers: ask an admin to correct a shift. Nothing changes until they approve. */
export function AskCorrection({ asked }: { asked: { date: string; start: string | null } | null }) {
  const mine = useLoad<{ items: Correction[] }>(WAITING);
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  // "Forgot to end shift?" on the shift card opens this with the day and the start filled in.
  useEffect(() => {
    if (asked) setOpen(true);
  }, [asked?.date, asked?.start]);
  return (
    <Card testID="ask-correction">
      <H2>{t('Ask for a correction')}</H2>
      <Muted>
        {t('Forgot to punch? Tell your admin the real times. Nothing changes until they approve.')}
      </Muted>
      {mine.data?.items.map((r) => (
        <Row key={r.id} wrap>
          <Pill kind="warn" label={t('Waiting')} />
          <Txt size={14}>
            {dayLabel(r.shiftDate)}: {punchTimes(r.requested.start, r.requested.end)}
          </Txt>
        </Row>
      ))}
      {sent ? <Notice kind="ok">{t('Sent to your admin.')}</Notice> : null}
      <Btn
        kind="ghost"
        label={t('Ask for a correction')}
        onPress={() => {
          setSent(false);
          setOpen(true);
        }}
        testID="ask-open"
      />
      <AskSheet
        open={open}
        asked={asked}
        onClose={() => setOpen(false)}
        onSent={() => {
          setOpen(false);
          setSent(true);
          void mine.reload();
        }}
      />
    </Card>
  );
}

function AskSheet({
  open,
  asked,
  onClose,
  onSent,
}: {
  open: boolean;
  asked: { date: string; start: string | null } | null;
  onClose: () => void;
  onSent: () => void;
}) {
  const today = seoulDate();
  const [date, setDate] = useState(asked?.date ?? today);
  const [edited, setEdited] = useState<{ start?: string; end?: string }>(
    asked?.start ? { start: asked.start } : {},
  );
  const [reason, setReason] = useState('');
  const act = useAction();
  // The times start on that day's punches, else its plan: a guess in plain sight, to change.
  const board = useLoad<ShiftBoard>(open && date ? `/dashboard/me?from=${date}&to=${date}` : null);
  const known = board.data?.employees[0]?.days.find((d) => d.date === date);
  const first = known?.sessions[0]?.startedAt;
  const last = known?.sessions.at(-1)?.endedAt;
  const start = edited.start ?? (first ? seoulTime(first) : (known?.planned?.startTime ?? '09:00'));
  const end = edited.end ?? (last ? seoulTime(last) : (known?.planned?.endTime ?? '18:00'));
  const late = date > today;
  const send = async () => {
    const ok = await act.run(async () => {
      await api.post('/punch-change-requests', {
        shiftDate: date,
        ...requestTimes(date, start, end),
        reason: reason.trim(),
      });
      return true;
    });
    if (!ok) return;
    good();
    setReason('');
    setEdited({});
    onSent();
  };
  return (
    <Sheet
      open={open}
      onClose={() => !act.busy && onClose()}
      testID="ask-sheet"
      foot={
        <Btn
          label={t('Send')}
          busy={act.busy}
          disabled={!reason.trim() || !date || late || !start || !end || start === end}
          onPress={() => void send()}
          testID="ask-send"
        />
      }
    >
      <H2>{t('Ask for a correction')}</H2>
      <DateField
        label={t('Shift date')}
        value={date}
        onChange={(d) => {
          setDate(d);
          setEdited({});
        }}
        testID="ask-date"
      />
      <Row gap={10} style={{ alignItems: 'flex-start' }}>
        <TimeField
          label={t('Start')}
          value={start}
          onChange={(v) => setEdited({ ...edited, start: v })}
          testID="ask-start"
        />
        <TimeField
          label={t('End')}
          value={end}
          onChange={(v) => setEdited({ ...edited, end: v })}
          testID="ask-end"
        />
      </Row>
      <Field
        label={t('Reason')}
        multiline
        maxLength={500}
        value={reason}
        onChangeText={setReason}
        testID="ask-reason"
      />
      <ErrorNote error={act.error} />
    </Sheet>
  );
}
