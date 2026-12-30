import { useEffect, useMemo, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { Image } from 'expo-image';
import {
  api,
  bad,
  Btn,
  C,
  Card,
  db,
  ErrorNote,
  good,
  H1,
  H2,
  LinkBtn,
  Loaded,
  messageOf,
  Muted,
  Notice,
  Page,
  Pill,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
} from '@manorg/app-native';
import type { Schemas } from '@manorg/contracts';
import { useAgain } from '../../lib/again';
import { dayText, seoulDate, seoulTime } from '../../lib/days';
import { useOpen } from '../../lib/open';
import { punchPlace, type PunchState, sendPunch } from '../../lib/punch';
import { useOrg, useSession } from '../../lib/session';
import { hoursText } from '../../lib/shift-text';
import {
  anyEntered,
  arrived,
  type Boxes,
  mySavedLines,
  type OutputDraft,
  oneDecimal,
  outputToSave,
  savedTotals,
  sending,
  sortProducts,
} from '../../shared';
import type { PageProps } from '../../pages/props';
import { DayNav } from '../checkout/bits';
import { Chips } from '../chips';
import { ConfirmSheet } from '../confirm-sheet';
import { NumberBox } from '../number-box';
import { Stats } from './output-days';
import { PinnedTasks } from './pinned';
import { MyTeams, type Team } from './teams';

type Product = Schemas['Product'];
type Day = Schemas['OutputDay'];
interface TeamNotice {
  product: { id: string; name: string };
  loggedBy: { id: string; name: string };
  team: { id: string; name: string };
  quantity: number;
  yours: number;
  asked: boolean;
}
/** What is asked before a save. */
type Asking = { kind: 'nothing' } | { kind: 'alone'; text: string } | null;

/**
 * An employee logs what they made, alone or in a team. The boxes are for what was made since the
 * last save and are added to it; what was typed stays on the phone until it is saved. Coming from
 * End shift, one press saves the output and ends the shift.
 */
export function MyOutput({ path, bottom, inTab, meId }: PageProps & { meId: string }) {
  const org = useOrg();
  const { me } = useSession();
  const go = useOpen();
  const asked = useMemo(() => new URLSearchParams(path.split('?')[1] ?? ''), [path]);
  const today = seoulDate();
  const askedDay = asked.get('date');
  const [chosen, setChosen] = useState(askedDay && askedDay <= today ? askedDay : null);
  const card = useLoad<PunchState>('/punch/card');
  // Output counts on the day the shift started, so a night shift opens on yesterday.
  const shiftDay = card.data?.outputDate ?? null;
  const date = chosen ?? shiftDay ?? today;
  const products = useLoad<{ items: Product[] }>(`/employees/${meId}/products`);
  const recipes = useLoad<{ items: { id: string; productId: string }[] }>('/recipes');
  const teams = useLoad<{ items: Team[] }>('/teams');
  const history = useLoad<{ days: Day[] }>(`/output?from=${date}&to=${date}`);
  useAgain(card.reload);
  const day = history.data?.days.find((d) => d.date === date);

  const key = `output.draft.${org.organization.id}.${date}`;
  const cook = asked.get('add');
  const pieces = Math.round(Number(asked.get('n')));
  const [boxes, setBoxes] = useState<Boxes>({});
  const [cleaning, setCleaning] = useState(0);
  const [kept, setKept] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [cooked, setCooked] = useState(false);
  const [mode, setMode] = useState('personal');
  const [saved, setSaved] = useState<string | null>(null);
  /** Shows what was typed for this day and not saved yet, also after the app was closed. */
  const showDraft = (d: OutputDraft, before: boolean) => {
    setBoxes(d.boxes);
    setCleaning(d.cleaning);
    setKept(before && (anyEntered(d.boxes) || d.cleaning > 0));
    setCorrecting(false);
  };
  const [shownFor, setShownFor] = useState<string | null>(null);
  if (shownFor !== key) {
    setShownFor(key);
    const d = readDraft(key);
    showDraft(d, true);
    // A finished cook offers its pieces here, ready to save.
    if (cook && pieces > 0 && !cooked)
      setBoxes({ ...d.boxes, personal: { ...d.boxes.personal, [cook]: pieces } });
  }
  const writeDraft = (d: OutputDraft) =>
    db.set(key, anyEntered(d.boxes) || d.cleaning || d.sent ? JSON.stringify(d) : null);
  const keep = (b: Boxes, min: number) => {
    setBoxes(b);
    setCleaning(min);
    setSaved(null);
    if (!correcting) writeDraft({ boxes: b, cleaning: min, sent: readDraft(key).sent });
  };
  const empty = () => {
    db.set(key, null);
    setCooked(true);
    showDraft({ boxes: {}, cleaning: 0 }, false);
  };
  // The answer to a save was lost, but it is there: it is not added a second time.
  const fresh = history.savedAt === null ? history.data : null;
  useEffect(() => {
    const d = readDraft(key);
    const left =
      fresh &&
      arrived(
        d,
        fresh.days.find((x) => x.date === date),
        meId,
      );
    if (!left) return;
    writeDraft(left);
    showDraft(left, true);
    setSaved(t('Output saved'));
  }, [fresh, key]);

  const act = useAction();
  const [asking, setAsking] = useState<Asking>(null);
  const [notices, setNotices] = useState<TeamNotice[]>([]);
  const [ending, setEnding] = useState(false);
  const [endError, setEndError] = useState<string | null>(null);
  const endAfter =
    card.data !== null &&
    card.data.status !== 'off' &&
    (asked.get('end') === '1' || card.data.endRequested === true);

  const list = sortProducts(
    products.data?.items ?? [],
    me?.preferences?.productSort ?? 'custom',
    (p) => ({ name: p.name, sortOrder: p.sortOrder, typeName: p.type?.name ?? null }),
  );
  const nameOf = (id: string) => list.find((p) => p.id === id)?.name ?? '';

  /** Ends the shift after the output is saved. With a team notice to read, the page stays. */
  const endNow = async (stay: boolean) => {
    setEnding(true);
    setEndError(null);
    try {
      const now = await api.get<PunchState>('/punch/card');
      if (now.status !== 'off') {
        const place =
          (now.needsLocation ?? now.startNeedsLocation) ? await punchPlace() : undefined;
        const res = await sendPunch('end', typeof place === 'object' ? place : undefined);
        if (res.endRefused) {
          bad();
          setEndError(
            t('Your output for {date} is not saved yet.', {
              date: dayText(res.endRefused.shiftDate),
            }),
          );
          return;
        }
        good();
        setSaved(t('Ended at {time}. Good work!', { time: seoulTime(res.serverTime) }));
      }
      if (stay) void card.reload();
      else go('/app');
    } catch (e) {
      bad();
      setEndError(messageOf(e));
    } finally {
      setEnding(false);
    }
  };

  const save = async (confirmAlone: boolean) => {
    const x = outputToSave({
      boxes,
      cleaning,
      correcting,
      day,
      teams: (teams.data?.items ?? []) as never,
      meId,
    });
    setNotices([]);
    setSaved(null);
    if (!correcting && !x.entered.length && !cleaning)
      return act.setError(t('Enter how many you made first.'));
    if (x.alone.length && !confirmAlone)
      return setAsking({
        kind: 'alone',
        text: x.alone
          .map((l) =>
            t('Did you make {n} {product} alone, beside the {team} you made with {with}?', {
              n: l.n,
              product: nameOf(l.productId),
              team: l.team,
              with: l.with,
            }),
          )
          .join(' '),
      });
    if (!correcting) writeDraft(sending({ boxes, cleaning }, x));
    const res = await act.run(() =>
      api.put<{ notices?: TeamNotice[] }>(`/output/${date}`, {
        lines: x.lines,
        cleaningMinutes: x.cleaningMinutes,
        confirmAlone,
      }),
    );
    setAsking(null);
    if (!res) return;
    good();
    setNotices(res.notices ?? []);
    setSaved(
      correcting
        ? t('Saved numbers corrected')
        : [
            t('Output saved'),
            ...x.entered.map((e) =>
              t('{product} +{n} (total {total})', {
                product: nameOf(e.productId),
                n: e.quantity,
                total: x.total(e.productId),
              }),
            ),
            ...(cleaning ? [t('Cleaning +{n} min', { n: cleaning })] : []),
          ].join(' · '),
    );
    if (correcting) showDraft(readDraft(key), true);
    else empty();
    void history.reload();
    if (endAfter && !correcting) await endNow(Boolean(res.notices?.length));
    else void card.reload();
  };

  const madeNothing = async () => {
    const ok = await act.run(async () => {
      await api.put(`/output/${date}`, {
        lines: [],
        cleaningMinutes: (day?.cleaningMinutes ?? 0) + cleaning,
        madeNothing: true,
      });
      return true;
    });
    setAsking(null);
    if (!ok) return;
    good();
    setSaved(t('Saved: nothing made on {date}', { date: dayText(date) }));
    empty();
    void history.reload();
    if (endAfter) await endNow(false);
    else void card.reload();
  };

  const team = teams.data?.items.find((x) => x.id === mode);
  const current = boxes[mode] ?? {};
  const recipeOf = new Map((recipes.data?.items ?? []).map((r) => [r.productId, r.id]));
  // Counted once and shared equally; nobody logs these again.
  const fromTeammates = (day?.team ?? []).filter((l) => l.loggedBy !== meId);
  const mine = mySavedLines(day, meId);
  const busy = act.busy || ending;
  return (
    <Page
      bottom={bottom}
      testID="my-output"
      refresh={
        <RefreshControl
          refreshing={false}
          onRefresh={() => {
            void history.reload();
            void products.reload();
            void teams.reload();
            void card.reload();
          }}
        />
      }
    >
      {inTab ? <H1>{t('Output')}</H1> : null}
      <DayNav day={date} onDay={setChosen} />
      <PinnedTasks />
      {shiftDay && shiftDay !== today && date === shiftDay ? (
        <Muted testID="shift-day-note">
          {t('Logging for your shift that started on {date}.', { date: dayText(shiftDay) })}
        </Muted>
      ) : shiftDay && shiftDay !== today && date === today ? (
        <Notice testID="shift-day-note">
          <Txt size={14} w={600} color={C.goldInk}>
            {t('Your shift started on {date}, so its output counts on that day.', {
              date: dayText(shiftDay),
            })}
          </Txt>
          <Btn
            small
            label={t('Log for {date}', { date: dayText(shiftDay) })}
            onPress={() => setChosen(shiftDay)}
          />
        </Notice>
      ) : null}
      {endAfter && !saved ? (
        <Notice testID="output-before-end">
          {t(
            'Your shift is paused. Enter your output for {date} and press “Save output and end shift”: both are done at once.',
            { date: dayText(date) },
          )}
        </Notice>
      ) : null}
      <TeamQuestions onDecided={() => void history.reload()} />
      {teams.data?.items.length ? (
        <Chips
          slide
          items={[
            { id: 'personal', label: t('Just me') },
            ...teams.data.items.map((x) => ({
              id: x.id,
              label: t('Team {name}', { name: x.name }),
            })),
          ]}
          on={[mode]}
          onPress={setMode}
        />
      ) : null}
      {team ? (
        <Muted>
          {t('Team numbers are counted once and shared equally: {names}.', {
            names: team.members.map((m) => m.name).join(', '),
          })}
        </Muted>
      ) : null}
      <Loaded
        state={products}
        isEmpty={(d) => !d.items.length}
        empty={t('No products are assigned to you yet. Ask your admin.')}
      >
        {() => (
          <Card
            testID="output-form"
            style={correcting ? { borderColor: C.gold, borderWidth: 1.5 } : undefined}
          >
            <Muted>
              {correcting
                ? t('Correcting the saved numbers for {date}. Saving replaces them.', {
                    date: dayText(date),
                  })
                : t('Enter what you made since your last save. It is added to the saved numbers.')}
            </Muted>
            {kept && !correcting ? (
              <Row between>
                <Muted style={{ flex: 1 }} color={C.goldInk} testID="output-kept">
                  {t('These numbers were typed before and are not saved yet.')}
                </Muted>
                <LinkBtn label={t('Clear')} onPress={empty} />
              </Row>
            ) : null}
            {list.map((p) => (
              <Row key={p.id} between>
                {p.imageUrl ? (
                  <Image
                    source={{ uri: p.imageUrl }}
                    style={{ width: 44, height: 44, borderRadius: 12 }}
                    contentFit="cover"
                    recyclingKey={p.id}
                  />
                ) : null}
                <View style={{ flex: 1 }}>
                  <Txt w={600}>{p.name}</Txt>
                  {recipeOf.get(p.id) ? (
                    <LinkBtn
                      label={t('Recipe')}
                      onPress={() => go(`/app/recipes/${recipeOf.get(p.id)}`)}
                    />
                  ) : null}
                </View>
                <NumberBox
                  label={t('{name} made', { name: p.name })}
                  placeholder={correcting ? '0' : '+'}
                  value={current[p.id] ?? 0}
                  onChange={(n) => keep({ ...boxes, [mode]: { ...current, [p.id]: n } }, cleaning)}
                  testID="output-box"
                />
              </Row>
            ))}
            <Row between style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 }}>
              <View style={{ flex: 1 }}>
                <Txt w={600}>{t('Cleaning')}</Txt>
                <Muted>{t('minutes')}</Muted>
              </View>
              <NumberBox
                label={t('Cleaning minutes')}
                placeholder={correcting ? '0' : '+'}
                value={cleaning}
                max={1440}
                onChange={(n) => keep(boxes, n)}
                testID="output-cleaning"
              />
            </Row>
            <ErrorNote error={act.error} />
            <Btn
              label={
                correcting
                  ? t('Save corrected numbers')
                  : endAfter
                    ? t('Save output and end shift')
                    : t('Save output')
              }
              busy={busy && !asking}
              disabled={busy || !fresh}
              onPress={() => void save(false)}
              style={{ minHeight: 56 }}
              testID="save-output"
            />
            {history.savedAt ? (
              <Muted center>
                {t('Saving needs a connection. What you type stays on this phone.')}
              </Muted>
            ) : null}
            {correcting ? (
              <Btn
                kind="ghost"
                label={t('Cancel')}
                onPress={() => showDraft(readDraft(key), true)}
              />
            ) : null}
            {/* Only while nothing is entered or saved, so it never wipes real numbers. */}
            {!correcting &&
            history.data &&
            !anyEntered(boxes) &&
            !fromTeammates.length &&
            !mine.length ? (
              <Btn
                kind="ghost"
                label={t('I made nothing')}
                disabled={busy}
                onPress={() => setAsking({ kind: 'nothing' })}
                testID="made-nothing"
              />
            ) : null}
          </Card>
        )}
      </Loaded>
      {saved ? (
        <Notice kind="ok" testID="output-saved">
          {saved}
        </Notice>
      ) : null}
      <ErrorNote error={endError} />
      {endAfter && !busy && (saved || !card.data?.endNeedsOutput) ? (
        <Card testID="end-after-output">
          <Txt>{t('Output saved. You can end your shift now.')}</Txt>
          <Btn label={t('End shift now')} onPress={() => void endNow(false)} />
        </Card>
      ) : null}
      {notices.map((n) => (
        <Notice key={`${n.team.id}${n.product.id}`} testID="output-notice">
          {n.asked
            ? t(
                '{name} already logged {n} {product} with you; you entered {yours}. We asked {name} to check which is right.',
                {
                  name: n.loggedBy.name,
                  n: n.quantity,
                  product: n.product.name,
                  yours: n.yours,
                },
              )
            : t('{name} already logged {n} {product} with you. It counts for you too.', {
                name: n.loggedBy.name,
                n: n.quantity,
                product: n.product.name,
              })}
        </Notice>
      ))}
      {fromTeammates.length ? (
        <Card testID="from-teammates">
          <H2>{t('Logged with you by teammates')}</H2>
          {fromTeammates.map((l) => (
            <Row key={`${l.team.id}${l.productId}`} between>
              <View style={{ flex: 1 }}>
                <Txt w={600}>{`${l.name} · ${l.quantity}`}</Txt>
                <Muted>
                  {t('by {name}', {
                    name: l.members.find((m) => m.id === l.loggedBy)?.name ?? '',
                  })}
                </Muted>
              </View>
              <Pill label={t('{n} for you', { n: l.creditedQuantity })} />
            </Row>
          ))}
          <Muted>{t('Counted once and shared equally. Do not log these again.')}</Muted>
        </Card>
      ) : null}
      {(mine.length || day?.cleaningMinutes) && !correcting ? (
        <Card testID="saved-today">
          <H2>{t('Saved for {date}', { date: dayText(date) })}</H2>
          {mine.map((l) => (
            <Row key={l.key} between>
              <View style={{ flex: 1 }}>
                <Txt>{l.name}</Txt>
                {l.team ? <Muted>{t('Team {name}', { name: l.team })}</Muted> : null}
              </View>
              <Txt w={800}>{l.n}</Txt>
            </Row>
          ))}
          {day?.cleaningMinutes ? (
            <Row between>
              <Txt style={{ flex: 1 }}>{t('Cleaning')}</Txt>
              <Txt w={800}>{t('{n} min', { n: day.cleaningMinutes })}</Txt>
            </Row>
          ) : null}
          <Btn
            small
            kind="ghost"
            icon="edit"
            label={t('Correct saved numbers')}
            disabled={!fresh}
            onPress={() => {
              setBoxes(savedTotals(day, meId));
              setCleaning(day?.cleaningMinutes ?? 0);
              setSaved(null);
              setCorrecting(true);
            }}
            testID="correct-saved"
          />
        </Card>
      ) : null}
      {day ? (
        <Card testID="output-summary">
          <Stats
            items={[
              [t('Items credited'), String(oneDecimal(day.creditedQuantity))],
              [t('Expected time'), hoursText(Math.round(day.expectedMinutes))],
              [t('Cleaning'), t('{n} min', { n: day.cleaningMinutes })],
            ]}
          />
        </Card>
      ) : null}
      <LinkBtn label={t('Output history')} onPress={() => go('/app/output-history')} />
      <MyTeams teams={teams.data?.items ?? null} onChange={() => void teams.reload()} />
      <ConfirmSheet
        open={asking?.kind === 'alone'}
        title={t('Made alone as well?')}
        text={asking?.kind === 'alone' ? asking.text : ''}
        ok={t('Yes, alone as well')}
        busy={act.busy}
        error={act.error}
        onConfirm={() => void save(true)}
        onCancel={() => setAsking(null)}
      />
      <ConfirmSheet
        open={asking?.kind === 'nothing'}
        title={t('I made nothing')}
        text={t('Save that you made nothing on {date}?', { date: dayText(date) })}
        ok={endAfter ? t('Save and end shift') : t('Save')}
        busy={act.busy}
        error={act.error}
        onConfirm={() => void madeNothing()}
        onCancel={() => setAsking(null)}
      />
    </Page>
  );
}

function readDraft(key: string): OutputDraft {
  try {
    const d = JSON.parse(db.get(key) ?? '') as OutputDraft;
    return { boxes: d.boxes ?? {}, cleaning: d.cleaning || 0, sent: d.sent };
  } catch {
    return { boxes: {}, cleaning: 0 };
  }
}

interface Question {
  id: string;
  date: string;
  product: { name: string };
  raisedBy: { name: string };
  loggedQuantity: number;
  quantity: number;
}

/** A teammate logged the same cooking with another number: whoever logged it first decides. */
function TeamQuestions({ onDecided }: { onDecided: () => void }) {
  const open = useLoad<{ items: Question[] }>('/output/disputes');
  const act = useAction();
  if (!open.data?.items.length) return null;
  const decide = (id: string, decision: 'keep' | 'change') =>
    act.run(async () => {
      await api.post(`/output/disputes/${id}/decision`, { decision });
      good();
      void open.reload();
      onDecided();
    });
  return (
    <Card testID="team-questions" style={{ borderColor: C.gold }}>
      {open.data.items.map((q) => (
        <View key={q.id} style={{ gap: 8 }}>
          <Txt>
            {t(
              '{name} logged {n} {product} with you on {date}; you logged {logged}. Which is right?',
              {
                name: q.raisedBy.name,
                n: q.quantity,
                product: q.product.name,
                date: dayText(q.date),
                logged: q.loggedQuantity,
              },
            )}
          </Txt>
          <Row>
            <Btn
              style={{ flex: 1 }}
              kind="ghost"
              label={t('Keep {n}', { n: q.loggedQuantity })}
              disabled={act.busy}
              onPress={() => void decide(q.id, 'keep')}
            />
            <Btn
              style={{ flex: 1 }}
              label={t('Change to {n}', { n: q.quantity })}
              disabled={act.busy}
              onPress={() => void decide(q.id, 'change')}
              testID="question-change"
            />
          </Row>
        </View>
      ))}
      <ErrorNote error={act.error} />
    </Card>
  );
}
