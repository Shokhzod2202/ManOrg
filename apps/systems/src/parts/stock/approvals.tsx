import { useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  Card,
  ErrorNote,
  Field,
  good,
  Loaded,
  type LoadState,
  Muted,
  Pill,
  Row,
  t,
  Txt,
  useAction,
} from '@manorg/app-native';
import { dayText } from '../../lib/days';

export interface PendingCount {
  id: string;
  note?: string | null;
  submittedBy: { name?: string | null };
  submittedAt: string;
  lines: {
    productId: string;
    productName?: string | null;
    counted: number;
    system: number;
    difference: number;
  }[];
}

/** Counts that wait for a yes: approve, or send back with a reason so they count again. */
export function Approvals({
  state,
  onDone,
}: {
  state: LoadState<{ items: PendingCount[] }>;
  onDone: () => void;
}) {
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const act = useAction();
  const review = async (id: string, approve: boolean) => {
    const ok = await act.run(async () => {
      await api.post(
        `/market/stock/counts/${id}/review`,
        approve ? { approve } : { approve, note: reason.trim() },
      );
      return true;
    });
    if (!ok) return;
    good();
    setRejecting(null);
    setReason('');
    onDone();
  };
  return (
    <Loaded state={state} isEmpty={(d) => !d.items.length} empty={t('No counts waiting.')}>
      {(d) => (
        <>
          <ErrorNote error={act.error} />
          {d.items.map((c) => (
            <Card key={c.id} testID="pending-count">
              <Row between>
                <View style={{ flex: 1 }}>
                  <Txt w={700}>{c.submittedBy.name}</Txt>
                  <Muted>
                    {dayText(c.submittedAt)}
                    {c.note ? ` · ${c.note}` : ''}
                  </Muted>
                </View>
                <Pill kind="warn" label={t('To approve')} />
              </Row>
              {c.lines.map((l) => (
                <Row key={l.productId} between>
                  <Txt size={14} style={{ flex: 1 }}>
                    {l.productName}
                  </Txt>
                  <Txt size={14}>
                    {l.system} →{' '}
                    <Txt size={14} w={800}>
                      {l.counted}
                    </Txt>
                  </Txt>
                  <Pill
                    kind={l.difference < 0 ? 'bad' : l.difference ? 'warn' : 'ok'}
                    label={
                      l.difference
                        ? l.difference > 0
                          ? `+${l.difference}`
                          : String(l.difference)
                        : t('OK')
                    }
                  />
                </Row>
              ))}
              {rejecting === c.id ? (
                <>
                  <Field
                    label={t('Reason')}
                    value={reason}
                    onChangeText={setReason}
                    placeholder={t('Why? e.g. count aisle 3 again')}
                    maxLength={300}
                    autoFocus
                  />
                  <Row>
                    <Btn
                      style={{ flex: 1 }}
                      kind="ghost"
                      label={t('Cancel')}
                      onPress={() => setRejecting(null)}
                    />
                    <Btn
                      style={{ flex: 1 }}
                      label={t('Reject count')}
                      busy={act.busy}
                      disabled={!reason.trim()}
                      onPress={() => void review(c.id, false)}
                    />
                  </Row>
                </>
              ) : (
                <Row>
                  <Btn
                    style={{ flex: 1 }}
                    kind="ghost"
                    label={t('Reject')}
                    onPress={() => {
                      setReason('');
                      setRejecting(c.id);
                    }}
                  />
                  <Btn
                    style={{ flex: 1 }}
                    label={t('Approve')}
                    busy={act.busy}
                    onPress={() => void review(c.id, true)}
                    testID="count-approve"
                  />
                </Row>
              )}
            </Card>
          ))}
        </>
      )}
    </Loaded>
  );
}
