'use client';
import { useEffect, useMemo, useState } from 'react';
import { ErrorNote, Loaded, PageHead } from '../../../../components/ui';
import { ApiError, get, put } from '../../../../lib/api';
import { mark, t } from '../../../../lib/i18n';
import { useLoad } from '../../../../lib/use-load';

interface Channels {
  app: boolean;
  telegram: boolean;
}
interface Rule {
  admin: Channels;
  employee: Channels;
  people: string[];
}
interface TypeRow {
  type: string;
  group: string;
  audience: 'admins' | 'person';
  employees: boolean;
  custom: boolean;
  rule: Rule;
  usual: Rule;
}
interface Settings {
  version: number;
  types: TypeRow[];
  people: { userId: string; name: string; role: 'admin' | 'employee' }[];
}

const GROUPS: Record<string, string> = {
  orders: mark('Orders'),
  deliveries: mark('Deliveries'),
  payments: mark('Payments'),
  stock: mark('Stock'),
  people: mark('People'),
  tasks: mark('Tasks'),
  partners: mark('Partners'),
  checkout: mark('Handheld checkout'),
};

/** What each notice is about, in a few words. */
const LABEL: Record<string, string> = {
  'order.placed': mark('A store placed an order'),
  'order.change_requested': mark('A store asked to change an order'),
  'order.edited': mark('The supplier changed our order'),
  'order.confirmed': mark('The supplier confirmed our order'),
  'order.change_accepted': mark('Our order change was accepted'),
  'order.change_rejected': mark('Our order change was declined'),
  'order.prompt': mark('Time to order from a supplier'),
  'order.standing_due': mark('A standing order is ready to confirm'),
  'order.reminder': mark('Our reminder to order from a supplier'),
  'payment.own_reminder': mark('Our reminder to pay a supplier'),
  'payment.tax_invoice_missing': mark('A supplier’s tax invoice is missing'),
  'order.delivery_today': mark('Your delivery is today'),
  'delivery.completed': mark('A delivery arrived'),
  'delivery.approx_time_changed': mark('Delivery time changed'),
  'delivery.change_requested': mark('A delivery correction was asked for'),
  'delivery.change_approved': mark('A delivery correction was approved'),
  'delivery.change_rejected': mark('A delivery correction was declined'),
  'stock.receive_needed': mark('A delivery is waiting to go into stock'),
  'payment.requested': mark('A supplier asks for payment'),
  'payment.reminder': mark('Payment reminder from a supplier'),
  'payment.submitted': mark('A store sent a payment'),
  'payment.logged': mark('The supplier logged our payment'),
  'payment.approved': mark('Our payment was approved'),
  'payment.rejected': mark('Our payment was rejected'),
  'payment.reversed': mark('A payment was reversed'),
  'payment.confirmed': mark('A store confirmed a payment'),
  'payment.disputed': mark('A store disputed a payment'),
  'settlement.closed': mark('A settlement period closed'),
  'stock.expiring': mark('Stock expiring soon'),
  'stock.expired': mark('Stock expired'),
  'stock.near_expiry': mark('Daily near-expiry count'),
  'stock.low': mark('Items are running out'),
  'stock.count_submitted': mark('A stock count was sent'),
  'stock.count_approved': mark('My stock count was approved'),
  'stock.count_rejected': mark('My stock count was rejected'),
  'application.created': mark('Someone applied to join'),
  'payment.balance_proposed': mark('Someone asks to confirm what is owed'),
  'payment.balance_agreed': mark('What is owed was confirmed'),
  'supplier.access_offered': mark('A store asks you to look after its list'),
  'supplier.access_decided': mark('A supplier accepted or declined our list'),
  'supplier.access_ended': mark('A shared list ended'),
  'supplier.price_changed': mark('A supplier changed a price on our list'),
  'order.shared': mark('An order on a list you look after'),
  'supplier.disconnected': mark('A store disconnected'),
  'punch.flagged': mark('A punch looks wrong'),
  'punch.change_decided': mark('My punch change was decided'),
  'task.assigned': mark('A task was given to me'),
  'task.completed': mark('A task was done'),
  'task.overdue': mark('A task is overdue'),
  'task.comment': mark('A comment on my task'),
  'task.reaction': mark('A reaction to my work'),
  'partner.details.request': mark('A partner asked to change business details'),
  'partner.details.decided': mark('Our business details change was decided'),
  'chat.message': mark('A message from a partner'),
  'checkout.transfer': mark('A client sent a transfer'),
  'checkout.name_mismatch': mark('A transfer was approved, and the amount or the name differs'),
  'checkout.pickup_order': mark('A client ordered for pickup, or cancelled it'),
  'checkout.refund_request': mark('A client asked for a refund'),
  'checkout.pay_later': mark('A client took items to pay later'),
  'checkout.coupon_glance': mark(
    'A coupon was approved by a bank SMS, and the amount or the name differs',
  ),
  'checkout.chat_message': mark('A message from a client'),
  'checkout.unregistered_scan': mark('A client scanned a barcode that is not in our products'),
};

const same = (a: Rule, b: Rule) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Decided 2026-12-10 (owner): who gets which notification, per type: admins and employees in the
 * app and on Telegram, plus named people. Money, partners' details and applications stay with
 * admins (the server refuses otherwise). Nothing changes until Save.
 */
export default function NotificationSettingsPage() {
  const state = useLoad(() => get<Settings>('/notification-settings'));
  // Kept here: the editor starts afresh from each saved version.
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!saved) return;
    const id = setTimeout(() => setSaved(false), 2500);
    return () => clearTimeout(id);
  }, [saved]);
  return (
    <div className="stack" data-testid="notification-settings">
      <PageHead
        title={t('Who gets notifications')}
        sub={t('Choose, for each notice, who gets it in the app and on Telegram.')}
      />
      <Loaded state={state}>
        {(s) => (
          <Editor
            key={s.version}
            s={s}
            saved={saved}
            onSaved={(n) => {
              state.setData(n);
              setSaved(true);
            }}
          />
        )}
      </Loaded>
    </div>
  );
}

function Editor({
  s,
  saved,
  onSaved,
}: {
  s: Settings;
  saved: boolean;
  onSaved: (s: Settings) => void;
}) {
  const [rules, setRules] = useState<Record<string, Rule>>(() =>
    Object.fromEntries(s.types.map((r) => [r.type, r.rule])),
  );
  const [custom, setCustom] = useState<Set<string>>(
    () => new Set(s.types.filter((r) => r.custom).map((r) => r.type)),
  );
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const original = useMemo(() => Object.fromEntries(s.types.map((r) => [r.type, r])), [s.types]);
  const dirty = s.types.some(
    (r) => custom.has(r.type) !== r.custom || !same(rules[r.type]!, r.rule),
  );
  const change = (type: string, next: Rule) => {
    setRules((r) => ({ ...r, [type]: next }));
    setCustom((c) => new Set(c).add(type));
  };
  const reset = (type: string) => {
    const row = original[type]!;
    setCustom((c) => {
      const n = new Set(c);
      n.delete(type);
      return n;
    });
    // Back to how it always went out: the server's default for a type with no rule.
    setRules((r) => ({ ...r, [type]: row.usual }));
  };
  const save = async () => {
    setSaving(true);
    setErr(null);
    try {
      const body = {
        version: s.version,
        rules: Object.fromEntries([...custom].map((type) => [type, rules[type]])),
      };
      onSaved(await put<Settings>('/notification-settings', body));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : t('Something went wrong. Try again.'));
    } finally {
      setSaving(false);
    }
  };

  const groups = [...new Set(s.types.map((r) => r.group))];
  const nameOf = new Map(s.people.map((p) => [p.userId, p.name]));
  return (
    <>
      <div className="ns-legend muted small">
        <span>{t('App')} = 🔔</span>
        <span>{t('Telegram')} = ✈️</span>
      </div>
      {groups.map((g) => (
        <section className="card ns-group" key={g}>
          <div className="ns-head">
            <h2>{t(GROUPS[g] ?? g)}</h2>
            <span className="ns-col">{t('Admins')}</span>
            <span className="ns-col">{t('Employees')}</span>
          </div>
          {s.types
            .filter((r) => r.group === g)
            .map((row) => {
              const rule = rules[row.type]!;
              const set = (who: 'admin' | 'employee', ch: keyof Channels) =>
                change(row.type, { ...rule, [who]: { ...rule[who], [ch]: !rule[who][ch] } });
              const choices = s.people.filter(
                (p) => (row.employees || p.role === 'admin') && !rule.people.includes(p.userId),
              );
              return (
                <div className="ns-row" key={row.type} data-testid={`ns-${row.type}`}>
                  <button
                    type="button"
                    className="ns-label"
                    aria-expanded={open === row.type}
                    onClick={() => setOpen(open === row.type ? null : row.type)}
                  >
                    {t(LABEL[row.type] ?? row.type)}
                    {custom.has(row.type) ? (
                      <span className="ns-dot" aria-label={t('Changed')} />
                    ) : null}
                    {rule.people.length ? (
                      <span className="muted small"> +{rule.people.length}</span>
                    ) : null}
                  </button>
                  <Pair ch={rule.admin} onToggle={(c) => set('admin', c)} label={t('Admins')} />
                  {row.employees ? (
                    <Pair
                      ch={rule.employee}
                      onToggle={(c) => set('employee', c)}
                      label={t('Employees')}
                    />
                  ) : (
                    <span className="ns-col muted small" title={t('Only admins can get this one.')}>
                      {t('Admins only')}
                    </span>
                  )}
                  {open === row.type ? (
                    <div className="ns-more">
                      {row.audience === 'person' ? (
                        <p className="muted small">
                          {t('This goes to one person, such as whoever the task is for.')}
                        </p>
                      ) : null}
                      <div className="chip-row ns-people">
                        {rule.people.map((id) => (
                          <button
                            key={id}
                            type="button"
                            className="chip on"
                            onClick={() =>
                              change(row.type, {
                                ...rule,
                                people: rule.people.filter((x) => x !== id),
                              })
                            }
                          >
                            {nameOf.get(id) ?? id} ✕
                          </button>
                        ))}
                        {choices.length ? (
                          <select
                            aria-label={t('Also send to')}
                            value=""
                            onChange={(e) =>
                              e.target.value &&
                              change(row.type, {
                                ...rule,
                                people: [...rule.people, e.target.value],
                              })
                            }
                          >
                            <option value="">+ {t('Also send to')}</option>
                            {choices.map((p) => (
                              <option key={p.userId} value={p.userId}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        ) : null}
                      </div>
                      {custom.has(row.type) ? (
                        <button
                          type="button"
                          className="ghost small-btn"
                          onClick={() => reset(row.type)}
                        >
                          {t('Back to the usual')}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
        </section>
      ))}
      {dirty || err || saved ? (
        <div className="ns-save">
          <ErrorNote error={err} />
          {saved ? <span className="muted small">{t('Saved')}</span> : null}
          <button type="button" disabled={!dirty || saving} onClick={save} data-testid="ns-save">
            {saving ? t('Saving…') : t('Save')}
          </button>
        </div>
      ) : null}
    </>
  );
}

function Pair({
  ch,
  onToggle,
  label,
}: {
  ch: Channels;
  onToggle: (c: keyof Channels) => void;
  label: string;
}) {
  return (
    <span className="ns-col ns-pair">
      <button
        type="button"
        className={ch.app ? 'ns-t on' : 'ns-t'}
        aria-pressed={ch.app}
        aria-label={`${label}: ${t('App')}`}
        onClick={() => onToggle('app')}
      >
        🔔
      </button>
      <button
        type="button"
        className={ch.telegram ? 'ns-t on' : 'ns-t'}
        aria-pressed={ch.telegram}
        aria-label={`${label}: ${t('Telegram')}`}
        onClick={() => onToggle('telegram')}
      >
        ✈️
      </button>
    </span>
  );
}
