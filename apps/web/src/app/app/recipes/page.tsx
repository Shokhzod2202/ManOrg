'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Empty, ErrorBox, Icon, Loading, PageHead } from '../../../components/ui';
import { type Schemas } from '../../../lib/api';
import { t } from '../../../lib/i18n';
import { clock, type RecipeSummary, type Run } from '../../../lib/recipes';
import { useSession } from '../../../lib/session';
import { useApi } from '../../../lib/use-api';
import { Select } from '../../../components/select';

/**
 * Decided 2026-11-30: recipes for products. Everyone sees them and cooks from them; admins write
 * them, one per product. "Cooking now" leads to the kitchen screen with every recipe on the go.
 */
export default function RecipesPage() {
  const { admin } = useSession();
  const router = useRouter();
  const { data, error, loading, reload } = useApi<{ items: RecipeSummary[] }>('/recipes');
  const runs = useApi<{ items: Run[] }>('/recipe-runs', 30_000);
  const products = useApi<{ items: Schemas['Product'][] }>(admin ? '/products' : null);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState('');
  const cooking = (runs.data?.items ?? []).filter((r) => r.status === 'cooking');
  const taken = new Set((data?.items ?? []).map((r) => r.productId));
  const free = (products.data?.items ?? []).filter((p) => !taken.has(p.id));
  const shown = (data?.items ?? []).filter(
    (r) =>
      !q.trim() || `${r.title} ${r.productName}`.toLowerCase().includes(q.trim().toLowerCase()),
  );

  return (
    <div className="page">
      <PageHead title={t('Recipes')} sub={t('Step by step, with timers. Cook several at once.')} />
      {cooking.length ? (
        <Link href="/app/recipes/cook" className="card cook-now" data-testid="cooking-now">
          <Icon name="recipe" />
          <span>
            <b>{t('Cooking now: {n}', { n: cooking.length })}</b>
            <br />
            <span className="muted small">{cooking.map((r) => r.title).join(' · ')}</span>
          </span>
          <span aria-hidden>›</span>
        </Link>
      ) : null}
      {admin ? (
        <section className="card">
          <h2>{t('New recipe')}</h2>
          {free.length ? (
            <div className="row wrap">
              <Select
                className="input"
                value={pick}
                onChange={(e) => setPick(e.target.value)}
                aria-label={t('Product')}
              >
                <option value="">{t('Choose a product…')}</option>
                {free.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
              <button
                type="button"
                className="btn"
                disabled={!pick}
                onClick={() => router.push(`/app/recipes/edit?product=${pick}`)}
              >
                {t('Write the recipe')}
              </button>
            </div>
          ) : (
            <span className="muted small">
              {products.data ? t('Every product has a recipe.') : t('Loading…')}
            </span>
          )}
        </section>
      ) : null}
      {data && data.items.length > 4 ? (
        <input
          className="input"
          type="search"
          placeholder={t('Search recipes')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label={t('Search recipes')}
        />
      ) : null}
      {loading && !data ? <Loading /> : null}
      <ErrorBox error={error} onRetry={reload} />
      {data && !data.items.length ? (
        <Empty>
          {admin
            ? t('No recipes yet. Choose a product above to write its recipe.')
            : t('No recipes yet. Your admin writes them.')}
        </Empty>
      ) : null}
      <div className="recipe-grid">
        {shown.map((r) => (
          <Link
            key={r.id}
            href={`/app/recipes/${r.id}`}
            className="card recipe-card"
            data-testid="recipe-card"
          >
            <img src={r.coverUrl ?? r.productImageUrl} alt="" className="recipe-cover" />
            <span className="recipe-card-text">
              <b>{r.title}</b>
              <span className="muted small">
                {[
                  t('{n} steps', { n: r.steps }),
                  r.timerSeconds ? `⏱ ${clock(r.timerSeconds)}` : null,
                  r.batchYield ? t('{n} pieces a batch', { n: r.batchYield }) : null,
                  r.videos ? t('{n} videos', { n: r.videos }) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
