'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { confirmAction } from '../../../../components/confirm';
import { MediaList } from '../../../../components/recipes/media';
import { Empty, ErrorBox, Loading, PageHead } from '../../../../components/ui';
import { post } from '../../../../lib/api';
import { t } from '../../../../lib/i18n';
import {
  alarm,
  amount,
  attention,
  byAttention,
  clock,
  keepAwake,
  left,
  type RecipeSummary,
  ringing,
  running,
  type Run,
  type RunTimer,
  unlockSound,
} from '../../../../lib/recipes';
import { useSession } from '../../../../lib/session';
import { toast } from '../../../../lib/toast';
import { useApi } from '../../../../lib/use-api';
import { Select } from '../../../../components/select';

type RunList = { serverTime: string; items: Run[] };

/**
 * Decided 2026-11-30: the kitchen screen. Every recipe on the go at once, ordered by what needs
 * the cook first: a timer that rang, then steps waiting for hands, then timers counting down.
 * Timers follow the server's clock; a timer that rings beeps, buzzes and flashes until it is
 * stopped. The screen stays on while something is cooking.
 */
export default function CookPage() {
  const { admin } = useSession();
  const [everyone, setEveryone] = useState(false);
  const runs = useApi<RunList>(`/recipe-runs${everyone ? '?all=true' : ''}`, 15_000);
  const recipes = useApi<{ items: RecipeSummary[] }>('/recipes');
  // Local copies replace a run as soon as an action answers, before the list reloads.
  const [fresh, setFresh] = useState<Record<string, Run>>({});
  const [offset, setOffset] = useState(0);
  const [, tick] = useState(0);
  const [pick, setPick] = useState('');
  const [batches, setBatches] = useState(1);

  useEffect(() => {
    if (runs.data) {
      setOffset(Date.parse(runs.data.serverTime) - Date.now());
      setFresh({});
    }
  }, [runs.data]);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const all = (runs.data?.items ?? []).map((r) => fresh[r.id] ?? r);
  for (const r of Object.values(fresh)) if (!all.some((x) => x.id === r.id)) all.push(r);
  const cooking = byAttention(
    all.filter((r) => r.status === 'cooking'),
    offset,
  );
  const finished = all.filter((r) => r.status !== 'cooking');

  // Ring: beep every few seconds while a timer has rung and is not stopped.
  const rang = cooking.flatMap((r) => r.timers.filter((x) => ringing(x, offset)).map((x) => x.id));
  const announced = useRef(new Set<string>());
  useEffect(() => {
    for (const id of rang) {
      if (announced.current.has(id)) continue;
      announced.current.add(id);
      const run = cooking.find((r) => r.timers.some((x) => x.id === id));
      const timer = run?.timers.find((x) => x.id === id);
      toast.error(t('Timer done: {label}', { label: timer?.label ?? '' }), run?.title);
    }
  });
  useEffect(() => {
    if (!rang.length) return;
    alarm();
    const id = setInterval(alarm, 4000);
    return () => clearInterval(id);
  }, [rang.join()]);

  // Keep the screen on while something is cooking.
  useEffect(() => {
    if (!cooking.length) return;
    let lock: { release: () => Promise<void> } | null = null;
    void keepAwake().then((l) => (lock = l));
    return () => void lock?.release().catch(() => undefined);
  }, [cooking.length > 0]);

  async function act(run: Run, path: string, body?: unknown) {
    unlockSound();
    try {
      const next = await post<Run>(`/recipe-runs/${run.id}/${path}`, body);
      setFresh((f) => ({ ...f, [next.id]: next }));
      setOffset(Date.parse(next.serverTime) - Date.now());
      return next;
    } catch {
      runs.reload();
      return null;
    }
  }

  async function start() {
    unlockSound();
    if (!pick) return;
    try {
      const run = await post<Run>('/recipe-runs', { recipeId: pick, batches });
      setFresh((f) => ({ ...f, [run.id]: run }));
      toast.ok(t('Cooking started'), run.title);
      setPick('');
      setBatches(1);
    } catch {
      // The red message says why.
    }
  }

  const top = cooking[0];
  return (
    <div className="page wide" onPointerDown={unlockSound}>
      <PageHead title={t('Cooking now')}>
        <div className="row wrap" style={{ justifyContent: 'center' }}>
          <Link href="/app/recipes" className="btn ghost small-btn">
            ← {t('Recipes')}
          </Link>
          {admin ? (
            <label className="row small" style={{ gap: 6 }}>
              <input
                type="checkbox"
                checked={everyone}
                onChange={(e) => setEveryone(e.target.checked)}
              />
              {t('Everyone’s cooking')}
            </label>
          ) : null}
        </div>
      </PageHead>
      <ErrorBox error={runs.error} onRetry={runs.reload} />

      <section className="card start-cook">
        <div className="row wrap">
          <Select
            className="input"
            value={pick}
            onChange={(e) => setPick(e.target.value)}
            aria-label={t('Recipe')}
          >
            <option value="">{t('Start another recipe…')}</option>
            {(recipes.data?.items ?? []).map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </Select>
          <input
            className="input qty"
            type="number"
            min={0.5}
            step={0.5}
            value={batches}
            aria-label={t('Batches')}
            onChange={(e) => setBatches(Math.max(0.5, Number(e.target.value) || 1))}
          />
          <span className="muted small">{t('batches')}</span>
          <button className="btn" disabled={!pick} onClick={() => void start()}>
            {t('Start')}
          </button>
        </div>
      </section>

      {top ? <UpNext run={top} offset={offset} /> : null}
      {runs.loading && !runs.data ? <Loading /> : null}
      {runs.data && !cooking.length ? (
        <Empty>{t('Nothing is cooking. Start a recipe above, or open one from Recipes.')}</Empty>
      ) : null}
      <div className="cook-grid">
        {cooking.map((r) => (
          <RunCard key={r.id} run={r} offset={offset} showWho={everyone} act={act} />
        ))}
      </div>
      {finished.length ? (
        <section className="card">
          <h2>{t('Finished today')}</h2>
          {finished.map((r) => (
            <div key={r.id} className="row wrap between">
              <span>
                <b>{r.title}</b>
                <span className="muted small">
                  {' '}
                  · {r.status === 'done' ? t('Done') : t('Stopped')}
                  {everyone ? ` · ${r.employee.name}` : ''}
                </span>
              </span>
              {r.status === 'done' && r.pieces && !everyone ? (
                <Link
                  className="btn ghost small-btn"
                  href={`/app/output?add=${r.productId}&n=${r.pieces}`}
                >
                  {t('Log {n} in Output', { n: r.pieces })}
                </Link>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}

/** One line on top: the thing to do now. */
function UpNext({ run, offset }: { run: Run; offset: number }) {
  const [kind] = attention(run, offset);
  const rang = run.timers.find((x) => ringing(x, offset));
  const soon = run.timers
    .filter((x) => running(x, offset))
    .sort((a, b) => left(a, offset) - left(b, offset))[0];
  const step = run.steps[run.stepIndex];
  return (
    <div className={kind === 0 ? 'up-next ring' : 'up-next'} data-testid="up-next">
      {kind === 0 && rang
        ? t('⏰ {label} is done ({recipe})', { label: rang.label, recipe: run.title })
        : kind === 1
          ? t('Your turn: {step} ({recipe})', { step: step?.title ?? '', recipe: run.title })
          : soon
            ? t('Next timer: {label} in {time} ({recipe})', {
                label: soon.label,
                time: clock(left(soon, offset)),
                recipe: run.title,
              })
            : run.title}
    </div>
  );
}

function RunCard({
  run,
  offset,
  showWho,
  act,
}: {
  run: Run;
  offset: number;
  showWho: boolean;
  act: (run: Run, path: string, body?: unknown) => Promise<Run | null>;
}) {
  const [show, setShow] = useState<'none' | 'ingredients' | 'rules'>('none');
  const step = run.steps[run.stepIndex];
  const last = run.stepIndex === run.steps.length - 1;
  const active = run.timers.filter((x) => !x.dismissedAt);
  const ringingHere = active.some((x) => ringing(x, offset));
  const stepTimer = active.find((x) => x.step === run.stepIndex);
  const waitHere = stepTimer && running(stepTimer, offset) && !step?.background;
  return (
    <section
      className={ringingHere ? 'card run-card ring' : 'card run-card'}
      data-testid="run-card"
    >
      <div className="row between wrap">
        <b className="run-title">
          {run.title}
          {run.batches !== 1 ? <span className="muted small"> × {run.batches}</span> : null}
        </b>
        <span className="muted small">
          {showWho ? `${run.employee.name} · ` : ''}
          {t('Step {n} of {m}', { n: run.stepIndex + 1, m: run.steps.length })}
        </span>
      </div>
      <div className="run-progress" aria-hidden>
        {run.steps.map((s, i) => (
          <span
            key={s.id}
            className={i < run.stepIndex ? 'done' : i === run.stepIndex ? 'now' : ''}
          />
        ))}
      </div>

      {active.length ? (
        <div className="timers">
          {active.map((x) => (
            <TimerChip key={x.id} timer={x} offset={offset} run={run} act={act} />
          ))}
        </div>
      ) : null}

      <h3 className="run-step">{step?.title}</h3>
      {step?.text ? <p className="recipe-text">{step.text}</p> : null}
      <MediaList items={step?.media ?? []} />
      {stepTimer && running(stepTimer, offset) && step?.background ? (
        <span className="pill blue">
          {t('This runs on its own. You can go on or cook something else.')}
        </span>
      ) : null}

      <div className="row wrap">
        <button
          type="button"
          className={show === 'ingredients' ? 'btn small-btn' : 'btn ghost small-btn'}
          onClick={() => setShow(show === 'ingredients' ? 'none' : 'ingredients')}
        >
          {t('Ingredients')}
        </button>
        {run.rules.length ? (
          <button
            type="button"
            className={show === 'rules' ? 'btn small-btn' : 'btn ghost small-btn'}
            onClick={() => setShow(show === 'rules' ? 'none' : 'rules')}
          >
            {t('Rules')} ({run.rules.length})
          </button>
        ) : null}
      </div>
      {show === 'ingredients' ? (
        <ul className="recipe-ings">
          {run.ingredients.map((i, n) => (
            <li key={n}>
              <span>
                {i.name}
                {i.note ? <span className="muted small"> · {i.note}</span> : null}
              </span>
              <b>
                {i.quantity === null || i.quantity === undefined
                  ? t('to taste')
                  : amount(i.quantity, i.unit ?? '')}
              </b>
            </li>
          ))}
        </ul>
      ) : null}
      {show === 'rules' ? (
        <ul className="rules-card">
          {run.rules.map((r, n) => (
            <li key={n}>{r}</li>
          ))}
        </ul>
      ) : null}

      <div className="row wrap run-actions">
        <button
          type="button"
          className="btn ghost"
          disabled={run.stepIndex === 0}
          onClick={() => void act(run, 'step', { toStep: run.stepIndex - 1 })}
        >
          ← {t('Back')}
        </button>
        {last ? (
          <button
            type="button"
            className="btn big-ish"
            onClick={async () => {
              const done = await act(run, 'finish');
              if (done) toast.ok(t('Done: {recipe}', { recipe: run.title }));
            }}
          >
            ✓ {t('Finish')}
          </button>
        ) : (
          <button
            type="button"
            className="btn big-ish"
            data-testid="next-step"
            onClick={async () => {
              if (
                waitHere &&
                !(await confirmAction(
                  t('The timer for this step is still counting. Go on anyway?'),
                  {
                    confirmLabel: t('Next step'),
                  },
                ))
              )
                return;
              void act(run, 'step', { toStep: run.stepIndex + 1 });
            }}
          >
            {t('Next step')} →
          </button>
        )}
        <button
          type="button"
          className="btn ghost small-btn"
          onClick={async () => {
            if (
              await confirmAction(t('Stop cooking {recipe}?', { recipe: run.title }), {
                confirmLabel: t('Stop'),
                danger: true,
              })
            )
              void act(run, 'stop');
          }}
        >
          {t('Stop')}
        </button>
      </div>
    </section>
  );
}

function TimerChip({
  timer,
  offset,
  run,
  act,
}: {
  timer: RunTimer;
  offset: number;
  run: Run;
  act: (run: Run, path: string, body?: unknown) => Promise<Run | null>;
}) {
  const rings = ringing(timer, offset);
  const secs = left(timer, offset);
  return (
    <div className={rings ? 'timer ring' : 'timer'} data-testid="timer">
      <span className="timer-label">{timer.label}</span>
      <b className="timer-time">{rings ? t('Done!') : clock(secs)}</b>
      <span className="row" style={{ gap: 4 }}>
        {rings ? (
          <button
            type="button"
            className="btn small-btn"
            onClick={() => void act(run, 'timer', { timerId: timer.id, action: 'dismiss' })}
          >
            {t('Stop alarm')}
          </button>
        ) : null}
        <button
          type="button"
          className="btn ghost small-btn"
          onClick={() => void act(run, 'timer', { timerId: timer.id, action: 'add', seconds: 60 })}
        >
          +1 {t('min')}
        </button>
        <button
          type="button"
          className="btn ghost small-btn"
          aria-label={t('Restart timer')}
          onClick={() => void act(run, 'timer', { timerId: timer.id, action: 'restart' })}
        >
          ↺
        </button>
      </span>
    </div>
  );
}
