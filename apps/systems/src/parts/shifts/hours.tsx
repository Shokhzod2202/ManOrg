import { useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  C,
  Card,
  count,
  ErrorNote,
  Field,
  good,
  H2,
  Icon,
  IconBtn,
  List,
  ListRow,
  Loaded,
  Muted,
  Notice,
  Row,
  Sheet,
  t,
  Txt,
  useAction,
  useLoad,
  won,
} from '@manorg/app-native';
import { seoulDay, seoulTime } from '../../lib/days';
import type { Membership } from '../../lib/menu';
import { hoursText, monthName } from '../../lib/shift-text';
import { dayLabel } from '../../lib/suppliers';
import { type Advance, monthMoved, type PersonHours, type WorkMonth } from '../../shared';
import { Stepper, Sums } from '../checkout/bits';
import { ConfirmSheet } from '../confirm-sheet';
import { DateField } from '../date-field';

const personName = (p: PersonHours) =>
  p.removedOn ? t('{name} (left)', { name: p.employee.name }) : p.employee.name;
const digits = (v: string) => v.replace(/\D/g, '').slice(0, 9);

/**
 * A month's hours from finished shifts only, never from the week plan. Admins log salary
 * advances; hourly pay is for owners only. Others read their own hours and advances.
 */
export function MonthHours({ org }: { org: Membership }) {
  const admin = org.role === 'admin';
  const [month, setMonth] = useState<string | null>(null);
  const data = useLoad<WorkMonth>(`/work-hours${month ? `?month=${month}` : ''}`);
  const [open, setOpen] = useState<string | null>(null);
  const shown = month ?? data.data?.month ?? null;
  const current = data.data?.today.slice(0, 7);
  const person = data.data?.people.find((p) => p.employee.id === open) ?? null;
  const again = () => void data.reload();
  return (
    <>
      {shown ? (
        <Stepper
          text={monthName(shown)}
          onBack={() => setMonth(monthMoved(shown, -1))}
          onNext={current && shown < current ? () => setMonth(monthMoved(shown, 1)) : undefined}
        />
      ) : null}
      <Loaded state={data} isEmpty={(d) => !d.people.length} empty={t('No hours this month yet.')}>
        {(d) => (
          <>
            {admin ? (
              <Sums
                testID="hours-sums"
                items={[
                  [hoursText(d.totals.minutes), t('Worked')],
                  [won(d.totals.advances), t('Salary advances')],
                ]}
              />
            ) : null}
            <Muted>{t('Finished shifts only, by server time. Breaks are left out.')}</Muted>
            {admin ? (
              <List testID="hours">
                {d.people.map((p, i) => (
                  <ListRow
                    key={p.employee.id}
                    first={i === 0}
                    testID="hours-person"
                    onPress={() => setOpen(p.employee.id)}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Txt w={700}>{personName(p)}</Txt>
                      <Muted>{about(p)}</Muted>
                      {p.unfinished ? (
                        <Txt size={13} w={600} color={C.red}>
                          {t('{n} not ended', { n: p.unfinished })}
                        </Txt>
                      ) : null}
                    </View>
                    <Txt w={800}>{hoursText(p.minutes)}</Txt>
                    <Icon name="right" size={18} color={C.muted} />
                  </ListRow>
                ))}
              </List>
            ) : (
              d.people.map((p) => (
                <Card key={p.employee.id} testID="hours-person">
                  <Row between>
                    <Muted>{about(p)}</Muted>
                    <Txt w={800} size={20}>
                      {hoursText(p.minutes)}
                    </Txt>
                  </Row>
                  <Days person={p} />
                  <Advances person={p} month={d} admin={false} onChanged={again} />
                </Card>
              ))
            )}
            <Sheet open={person !== null} onClose={() => setOpen(null)} testID="hours-sheet">
              {person ? (
                <>
                  <Row between>
                    <H2 style={{ flex: 1 }}>{personName(person)}</H2>
                    <Txt w={800} size={18}>
                      {hoursText(person.minutes)}
                    </Txt>
                  </Row>
                  <Days person={person} />
                  <Advances
                    key={`${d.month} ${person.employee.id}`}
                    person={person}
                    month={d}
                    admin
                    onChanged={again}
                  />
                  {org.owner ? (
                    <HourlyPay key={person.employee.id} person={person} onChanged={again} />
                  ) : null}
                </>
              ) : null}
            </Sheet>
          </>
        )}
      </Loaded>
    </>
  );
}

const about = (p: PersonHours) =>
  `${count(p.daysWorked, 'day')}${
    p.advances.total ? ` · ${t('advances {amount}', { amount: won(p.advances.total) })}` : ''
  }`;

function Days({ person: p }: { person: PersonHours }) {
  return (
    <View style={{ gap: 6 }}>
      <Txt w={700}>{t('Days worked')}</Txt>
      {p.days.length ? null : <Muted>{t('No finished shifts this month.')}</Muted>}
      {p.days.map((d) => (
        <Row key={d.date} between>
          <Txt>
            {dayLabel(d.date)}
            {d.shifts > 1 ? <Muted> · {t('{n} shifts', { n: d.shifts })}</Muted> : null}
          </Txt>
          <Txt w={700}>{hoursText(d.minutes)}</Txt>
        </Row>
      ))}
      {p.openSince.map((at) => (
        <Txt key={at} size={13} w={600} color={C.red}>
          {t('Not ended: started {date} {time}. It counts once ended.', {
            date: dayLabel(seoulDay(at)),
            time: seoulTime(at),
          })}
        </Txt>
      ))}
    </View>
  );
}

function Advances({
  person: p,
  month,
  admin,
  onChanged,
}: {
  person: PersonHours;
  month: WorkMonth;
  admin: boolean;
  onChanged: () => void;
}) {
  const inMonth = month.today >= month.from && month.today <= month.to;
  const [logging, setLogging] = useState(false);
  const [amount, setAmount] = useState('');
  const [paidOn, setPaidOn] = useState(inMonth ? month.today : month.to);
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState<Advance | 'new' | null>(null);
  const act = useAction();
  const value = Number(amount);
  const name = p.employee.name;
  const confirm = async () => {
    const what = asking;
    const ok = await act.run(async () => {
      if (what === 'new')
        await api.post('/salary-advances', {
          employeeId: p.employee.id,
          amount: value,
          paidOn,
          ...(note.trim() ? { note: note.trim() } : {}),
        });
      else if (what) await api.post(`/salary-advances/${what.id}/cancel`, {});
      return true;
    });
    if (!ok) return;
    good();
    setAsking(null);
    if (what === 'new') {
      setAmount('');
      setNote('');
      setLogging(false);
    }
    onChanged();
  };
  return (
    <View style={{ gap: 6 }} testID="advances">
      <Txt w={700}>{t('Salary advances')}</Txt>
      {p.advances.items.length ? null : <Muted>{t('No advances this month.')}</Muted>}
      {p.advances.items.map((a) => (
        <Row key={a.id} between>
          <View style={{ flex: 1 }}>
            <Txt>{dayLabel(a.paidOn)}</Txt>
            {a.note || a.cancelledAt ? (
              <Muted>
                {[a.note, a.cancelledAt ? t('cancelled') : null].filter(Boolean).join(' · ')}
              </Muted>
            ) : null}
          </View>
          <Txt
            w={700}
            color={a.cancelledAt ? C.muted : C.ink}
            style={a.cancelledAt ? { textDecorationLine: 'line-through' } : null}
          >
            {won(a.amount)}
          </Txt>
          {admin && !a.cancelledAt ? (
            <IconBtn
              name="close"
              label={t('Cancel the {amount} advance of {date}', {
                amount: won(a.amount),
                date: dayLabel(a.paidOn),
              })}
              onPress={() => setAsking(a)}
            />
          ) : null}
        </Row>
      ))}
      {!admin ? null : logging ? (
        <View style={{ gap: 10 }}>
          <Field
            label={t('Amount (₩)')}
            keyboardType="number-pad"
            value={amount}
            onChangeText={(v) => setAmount(digits(v))}
            testID="advance-amount"
          />
          <DateField
            label={t('Day the money was sent')}
            value={paidOn}
            onChange={setPaidOn}
            testID="advance-day"
          />
          <Field label={t('Note (optional)')} maxLength={200} value={note} onChangeText={setNote} />
          <Btn
            label={t('Log advance')}
            disabled={!(value > 0) || !paidOn || paidOn > month.today}
            onPress={() => setAsking('new')}
            testID="advance-log"
          />
        </View>
      ) : (
        <Btn
          kind="ghost"
          icon="plus"
          label={t('Log advance')}
          onPress={() => setLogging(true)}
          testID="advance-open"
        />
      )}
      <ConfirmSheet
        open={asking !== null}
        title={asking === 'new' ? t('Log this advance?') : t('Cancel this advance?')}
        text={
          asking && asking !== 'new'
            ? `${name} · ${won(asking.amount)} · ${dayLabel(asking.paidOn)}`
            : `${name} · ${won(value)} · ${paidOn ? dayLabel(paidOn) : ''}`
        }
        detail={
          asking === 'new'
            ? t('{name} sees it in My hours.', { name })
            : t('It stays listed as cancelled and no longer counts.')
        }
        ok={asking === 'new' ? t('Log advance') : t('Cancel advance')}
        danger={asking !== 'new'}
        busy={act.busy}
        error={act.error}
        onConfirm={() => void confirm()}
        onCancel={() => {
          act.setError(null);
          setAsking(null);
        }}
      />
    </View>
  );
}

/** What an hour of this person's work is paid, from now on; past days keep the pay they had. */
function HourlyPay({ person: p, onChanged }: { person: PersonHours; onChanged: () => void }) {
  const [value, setValue] = useState(p.hourlyRate === null ? '' : String(p.hourlyRate));
  const [saved, setSaved] = useState(false);
  const act = useAction();
  const save = async () => {
    setSaved(false);
    const ok = await act.run(async () => {
      await api.put(`/employees/${p.employee.id}/hourly-rate`, { hourlyRate: Number(value) });
      return true;
    });
    if (!ok) return;
    good();
    setSaved(true);
    onChanged();
  };
  return (
    <View style={{ gap: 6 }} testID="hourly-pay">
      <Txt w={700}>{t('Hourly pay')}</Txt>
      <Muted>{t('Only owners see this.')}</Muted>
      <Row style={{ alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          <Field
            label={t('Won per hour')}
            keyboardType="number-pad"
            value={value}
            onChangeText={(v) => {
              setSaved(false);
              setValue(digits(v).slice(0, 8));
            }}
            testID="hourly-rate"
          />
        </View>
        <Btn
          kind="ghost"
          label={t('Save')}
          busy={act.busy}
          disabled={value === '' || value === String(p.hourlyRate ?? '')}
          onPress={() => void save()}
          testID="hourly-save"
        />
      </Row>
      <ErrorNote error={act.error} />
      {p.laborCost === null ? null : (
        <Txt size={14}>
          {t('This month: {amount} for {hours}', {
            amount: won(p.laborCost),
            hours: hoursText(p.minutes),
          })}
        </Txt>
      )}
      {saved ? <Notice kind="ok">{t('Saved. It applies from now on.')}</Notice> : null}
    </View>
  );
}
