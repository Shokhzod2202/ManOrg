'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { MediaList } from '../../../../components/recipes/media';
import { ErrorBox, Loading, PageHead } from '../../../../components/ui';
import { post } from '../../../../lib/api';
import { t } from '../../../../lib/i18n';
import { amount, clock, type Recipe, type Run, unlockSound } from '../../../../lib/recipes';
import { useSession } from '../../../../lib/session';
import { toast } from '../../../../lib/toast';
import { useApi } from '../../../../lib/use-api';

/** Decided 2026-11-30: a recipe to read, scale and start cooking from. */
export default function RecipePage() {
  const { id } = useParams<{ id: string }>();
  const { admin } = useSession();
  const router = useRouter();
  const { data, error, loading, reload } = useApi<Recipe>(`/recipes/${id}`);
  const [batches, setBatches] = useState(1);
  const [busy, setBusy] = useState(false);

  async function start() {
    unlockSound();
    setBusy(true);
    try {
      const run = await post<Run>('/recipe-runs', { recipeId: id, batches });
      toast.ok(t('Cooking started'), run.title);
      router.push('/app/recipes/cook');
    } catch {
      // Shown by the "Not saved" message.
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) return <Loading />;
  if (!data) return <ErrorBox error={error} onRetry={reload} />;
  const total = data.steps.reduce((n, s) => n + (s.timerSeconds ?? 0), 0);
  return (
    <div className="page">
      <PageHead
        title={data.title}
        sub={data.product?.name !== data.title ? data.product?.name : undefined}
      >
        <div className="row wrap" style={{ justifyContent: 'center' }}>
          <Link href="/app/recipes" className="btn ghost small-btn">
            ← {t('Recipes')}
          </Link>
          {admin ? (
            <Link href={`/app/recipes/edit?id=${data.id}`} className="btn ghost small-btn">
              {t('Edit')}
            </Link>
          ) : null}
        </div>
      </PageHead>
      <MediaList items={data.media} />
      {data.description ? <p className="recipe-text">{data.description}</p> : null}

      <section className="card start-cook">
        <div className="row wrap between">
          <label className="row" style={{ gap: 8 }}>
            {t('Batches')}
            <span className="stepper">
              <button
                type="button"
                className="btn ghost"
                aria-label={t('Fewer batches')}
                onClick={() => setBatches(Math.max(0.5, batches - (batches > 1 ? 1 : 0.5)))}
              >
                −
              </button>
              <b data-testid="batches">{batches}</b>
              <button
                type="button"
                className="btn ghost"
                aria-label={t('More batches')}
                onClick={() => setBatches(Math.min(100, batches < 1 ? 1 : batches + 1))}
              >
                +
              </button>
            </span>
          </label>
          <span className="muted small">
            {[
              data.batchYield
                ? t('{n} pieces', { n: Math.round(data.batchYield * batches) })
                : null,
              t('{n} steps', { n: data.steps.length }),
              total ? `⏱ ${clock(total)}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>
        <button
          className="btn big"
          disabled={busy || !data.steps.length}
          onClick={() => void start()}
          data-testid="start-cooking"
        >
          {busy ? t('Starting…') : t('Start cooking')}
        </button>
        {!data.steps.length ? (
          <span className="muted small">{t('Add steps to this recipe before cooking.')}</span>
        ) : null}
      </section>

      {data.ingredients.length ? (
        <section className="card">
          <h2>{t('Ingredients')}</h2>
          <ul className="recipe-ings">
            {data.ingredients.map((i, n) => (
              <li key={n}>
                <span>
                  {i.name}
                  {i.note ? <span className="muted small"> · {i.note}</span> : null}
                </span>
                <b>
                  {i.quantity === null || i.quantity === undefined
                    ? t('to taste')
                    : amount(i.quantity * batches, i.unit ?? '')}
                </b>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {data.rules.length ? (
        <section className="card rules-card">
          <h2>{t('Rules')}</h2>
          <ul>
            {data.rules.map((r, n) => (
              <li key={n}>{r}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="card">
        <h2>{t('Steps')}</h2>
        <ol className="recipe-steps">
          {data.steps.map((s) => (
            <li key={s.id}>
              <div className="row wrap between">
                <b>{s.title}</b>
                {s.timerSeconds ? (
                  <span className={s.background ? 'pill blue' : 'pill'}>
                    ⏱ {clock(s.timerSeconds)}
                    {s.background ? ` · ${t('runs on its own')}` : ''}
                  </span>
                ) : null}
              </div>
              {s.text ? <p className="recipe-text">{s.text}</p> : null}
              <MediaList items={s.media ?? []} />
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
