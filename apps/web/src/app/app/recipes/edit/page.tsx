'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { confirmAction } from '../../../../components/confirm';
import { MediaList } from '../../../../components/recipes/media';
import { ErrorBox, Loading, PageHead } from '../../../../components/ui';
import { api, type ApiError, del, get, post, put, type Schemas } from '../../../../lib/api';
import { t } from '../../../../lib/i18n';
import { type Media, type Recipe, stepId } from '../../../../lib/recipes';
import { toast } from '../../../../lib/toast';
import { useApi } from '../../../../lib/use-api';
import { Select } from '../../../../components/select';

type Ing = Schemas['RecipeIngredient'];
type Step = Schemas['RecipeStep'] & { media: Media[] };
interface Form {
  productId: string;
  title: string;
  description: string;
  batchYield: string;
  ingredients: Ing[];
  rules: string[];
  steps: Step[];
  media: Media[];
}

const blank = (productId: string): Form => ({
  productId,
  title: '',
  description: '',
  batchYield: '',
  ingredients: [],
  rules: [],
  steps: [{ id: stepId(), title: '', text: '', timerSeconds: null, background: false, media: [] }],
  media: [],
});

const fromRecipe = (r: Recipe): Form => ({
  productId: r.product?.id ?? '',
  title: r.title,
  description: r.description,
  batchYield: r.batchYield ? String(r.batchYield) : '',
  ingredients: r.ingredients,
  rules: r.rules,
  steps: r.steps.map((s) => ({ ...s, media: s.media ?? [] })),
  media: r.media,
});

/** Media keys and kinds only: links are made fresh each time. */
const plain = (m: Media[]) => m.map(({ kind, key }) => ({ kind, key }));

/**
 * Decided 2026-11-30: write or change a product's recipe: photos and videos, ingredients with
 * amounts for one batch, rules, and steps with timers (a timer that runs on its own lets the
 * cook go on meanwhile). Nothing is saved until Save.
 */
export default function RecipeEditPage() {
  const router = useRouter();
  const [id, setId] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [saved, setSaved] = useState('');
  const [version, setVersion] = useState(0);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(0);
  const products = useApi<{ items: Schemas['Product'][] }>('/products');
  const ingredients = useApi<{ items: Schemas['Ingredient'][] }>('/ingredients');

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const rid = q.get('id');
    if (rid) {
      setId(rid);
      get<Recipe>(`/recipes/${rid}`)
        .then((r) => {
          const f = fromRecipe(r);
          setForm(f);
          setSaved(JSON.stringify(f));
          setVersion(r.version);
        })
        .catch((e: ApiError) => setErr(e));
    } else {
      const f = blank(q.get('product') ?? '');
      setForm(f);
      setSaved(JSON.stringify(f));
    }
  }, []);

  const dirty = form !== null && JSON.stringify(form) !== saved;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (!form) return err ? <ErrorBox error={err} /> : <Loading />;
  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });
  const setStep = (i: number, patch: Partial<Step>) =>
    set({ steps: form.steps.map((s, n) => (n === i ? { ...s, ...patch } : s)) });

  async function upload(files: FileList | null, into: (m: Media[]) => void) {
    if (!files?.length) return;
    setUploading((n) => n + files.length);
    const added: Media[] = [];
    for (const file of Array.from(files)) {
      try {
        const fd = new FormData();
        fd.append('file', file);
        added.push(await api<Media>('POST', '/recipe-media', { form: fd }));
      } catch {
        // The red message says why.
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (added.length) into(added);
  }

  async function save() {
    if (!form) return;
    setErr(null);
    setBusy(true);
    const body = {
      productId: form.productId,
      title: form.title.trim(),
      description: form.description.trim(),
      batchYield: form.batchYield.trim() ? Math.round(Number(form.batchYield)) : null,
      ingredients: form.ingredients
        .filter((i) => i.name.trim())
        .map((i) => ({
          ingredientId: i.ingredientId ?? null,
          name: i.name.trim(),
          quantity: i.quantity ?? null,
          unit: i.unit ?? '',
          note: i.note ?? '',
        })),
      rules: form.rules.map((r) => r.trim()).filter(Boolean),
      steps: form.steps.map((s) => ({
        id: s.id,
        title: s.title.trim(),
        text: (s.text ?? '').trim(),
        timerSeconds: s.timerSeconds || null,
        background: Boolean(s.background) && Boolean(s.timerSeconds),
        media: plain(s.media),
      })),
      media: plain(form.media),
    };
    try {
      const r = id
        ? await put<Recipe>(`/recipes/${id}`, body, { ifMatch: version })
        : await post<Recipe>('/recipes', body);
      const f = fromRecipe(r);
      setForm(f);
      setSaved(JSON.stringify(f));
      setVersion(r.version);
      toast.ok(id ? t('Recipe saved') : t('Recipe added'), r.title);
      if (!id) {
        setId(r.id);
        router.replace(`/app/recipes/edit?id=${r.id}`);
      }
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!id) return;
    const ok = await confirmAction(t('Delete this recipe? Cooks in progress keep their copy.'), {
      confirmLabel: t('Delete'),
      danger: true,
    });
    if (!ok) return;
    try {
      await del(`/recipes/${id}`);
      toast.ok(t('Recipe deleted'));
      router.push('/app/recipes');
    } catch (e) {
      setErr(e as ApiError);
    }
  }

  const ingList = ingredients.data?.items ?? [];
  return (
    <div className="page">
      <PageHead title={id ? t('Edit recipe') : t('New recipe')} />
      <ErrorBox error={err} />
      <section className="card stack">
        <label className="field">
          {t('Product')}
          <Select
            value={form.productId}
            onChange={(e) => set({ productId: e.target.value })}
            aria-label={t('Product')}
          >
            <option value="">{t('Choose a product…')}</option>
            {(products.data?.items ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </label>
        <div className="grid2">
          <label className="field">
            {t('Recipe name (optional)')}
            <input
              value={form.title}
              placeholder={t('The product’s name')}
              onChange={(e) => set({ title: e.target.value })}
            />
          </label>
          <label className="field">
            {t('Pieces one batch makes')}
            <input
              type="number"
              min={1}
              inputMode="numeric"
              value={form.batchYield}
              onChange={(e) => set({ batchYield: e.target.value })}
            />
          </label>
        </div>
        <label className="field">
          {t('About this recipe')}
          <textarea
            rows={3}
            maxLength={4000}
            value={form.description}
            onChange={(e) => set({ description: e.target.value })}
          />
        </label>
        <MediaList
          items={form.media}
          onRemove={(i) => set({ media: form.media.filter((_, n) => n !== i) })}
        />
        <UploadButton
          onFiles={(f) =>
            upload(f, (m) =>
              setForm((cur) => (cur ? { ...cur, media: [...cur.media, ...m] } : cur)),
            )
          }
        />
      </section>

      <section className="card stack">
        <h2>{t('Ingredients for one batch')}</h2>
        {form.ingredients.map((ing, i) => (
          <div key={i} className="ing-row">
            <Select
              className="input"
              aria-label={t('Ingredient')}
              value={ing.ingredientId ?? ''}
              onChange={(e) => {
                const found = ingList.find((x) => x.id === e.target.value);
                const next = [...form.ingredients];
                next[i] = {
                  ...ing,
                  ingredientId: found?.id ?? null,
                  name: found?.name ?? ing.name,
                  unit: ing.unit || found?.packUnit || '',
                };
                set({ ingredients: next });
              }}
            >
              <option value="">{t('Other (type a name)')}</option>
              {ingList.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
            {!ing.ingredientId ? (
              <input
                className="input"
                placeholder={t('Name')}
                aria-label={t('Name')}
                value={ing.name}
                onChange={(e) => {
                  const next = [...form.ingredients];
                  next[i] = { ...ing, name: e.target.value };
                  set({ ingredients: next });
                }}
              />
            ) : null}
            <input
              className="input qty"
              type="number"
              min={0}
              step="any"
              placeholder={t('Amount')}
              aria-label={t('Amount')}
              value={ing.quantity ?? ''}
              onChange={(e) => {
                const next = [...form.ingredients];
                next[i] = {
                  ...ing,
                  quantity: e.target.value === '' ? null : Number(e.target.value),
                };
                set({ ingredients: next });
              }}
            />
            <input
              className="input unit"
              placeholder={t('Unit')}
              aria-label={t('Unit')}
              value={ing.unit ?? ''}
              onChange={(e) => {
                const next = [...form.ingredients];
                next[i] = { ...ing, unit: e.target.value };
                set({ ingredients: next });
              }}
            />
            <input
              className="input"
              placeholder={t('Note (e.g. sifted)')}
              aria-label={t('Note')}
              value={ing.note ?? ''}
              onChange={(e) => {
                const next = [...form.ingredients];
                next[i] = { ...ing, note: e.target.value };
                set({ ingredients: next });
              }}
            />
            <button
              type="button"
              className="btn ghost small-btn"
              aria-label={t('Remove {name}', { name: ing.name })}
              onClick={() => set({ ingredients: form.ingredients.filter((_, n) => n !== i) })}
            >
              ✕
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn ghost"
          onClick={() =>
            set({
              ingredients: [
                ...form.ingredients,
                { ingredientId: null, name: '', quantity: null, unit: '', note: '' },
              ],
            })
          }
        >
          + {t('Add an ingredient')}
        </button>
      </section>

      <section className="card stack">
        <h2>{t('Rules')}</h2>
        <span className="muted small">
          {t('What must always be right, e.g. "Oven at 220 °C" or "Dough must double".')}
        </span>
        {form.rules.map((r, i) => (
          <div key={i} className="row">
            <input
              className="input"
              style={{ flex: 1 }}
              aria-label={t('Rule')}
              value={r}
              onChange={(e) =>
                set({ rules: form.rules.map((x, n) => (n === i ? e.target.value : x)) })
              }
            />
            <button
              type="button"
              className="btn ghost small-btn"
              aria-label={t('Remove')}
              onClick={() => set({ rules: form.rules.filter((_, n) => n !== i) })}
            >
              ✕
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn ghost"
          onClick={() => set({ rules: [...form.rules, ''] })}
        >
          + {t('Add a rule')}
        </button>
      </section>

      <section className="card stack">
        <h2>{t('Steps')}</h2>
        {form.steps.map((s, i) => (
          <div key={s.id} className="step-edit" data-testid="step-edit">
            <div className="row between">
              <b>{t('Step {n}', { n: i + 1 })}</b>
              <span className="row" style={{ gap: 4 }}>
                <button
                  type="button"
                  className="btn ghost small-btn"
                  aria-label={t('Move up')}
                  disabled={i === 0}
                  onClick={() => {
                    const next = [...form.steps];
                    [next[i - 1], next[i]] = [next[i]!, next[i - 1]!];
                    set({ steps: next });
                  }}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="btn ghost small-btn"
                  aria-label={t('Move down')}
                  disabled={i === form.steps.length - 1}
                  onClick={() => {
                    const next = [...form.steps];
                    [next[i + 1], next[i]] = [next[i]!, next[i + 1]!];
                    set({ steps: next });
                  }}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="btn ghost small-btn"
                  aria-label={t('Remove step {n}', { n: i + 1 })}
                  onClick={() => set({ steps: form.steps.filter((_, n) => n !== i) })}
                >
                  ✕
                </button>
              </span>
            </div>
            <input
              className="input"
              placeholder={t('Short name, e.g. Knead the dough')}
              aria-label={t('Step name')}
              value={s.title}
              onChange={(e) => setStep(i, { title: e.target.value })}
            />
            <textarea
              className="input"
              rows={3}
              placeholder={t('What to do, step by step')}
              aria-label={t('Instructions')}
              value={s.text ?? ''}
              onChange={(e) => setStep(i, { text: e.target.value })}
            />
            <div className="row wrap">
              <span>⏱ {t('Timer')}</span>
              <input
                className="input qty"
                type="number"
                min={0}
                placeholder="0"
                aria-label={t('Minutes')}
                value={s.timerSeconds ? Math.floor(s.timerSeconds / 60) : ''}
                onChange={(e) =>
                  setStep(i, {
                    timerSeconds:
                      Math.max(0, Number(e.target.value)) * 60 + ((s.timerSeconds ?? 0) % 60) ||
                      null,
                  })
                }
              />
              <span className="muted small">{t('min')}</span>
              <input
                className="input qty"
                type="number"
                min={0}
                max={59}
                placeholder="0"
                aria-label={t('Seconds')}
                value={s.timerSeconds && s.timerSeconds % 60 ? s.timerSeconds % 60 : ''}
                onChange={(e) =>
                  setStep(i, {
                    timerSeconds:
                      Math.floor((s.timerSeconds ?? 0) / 60) * 60 +
                        Math.min(59, Math.max(0, Number(e.target.value))) || null,
                  })
                }
              />
              <span className="muted small">{t('sec')}</span>
              {s.timerSeconds ? (
                <label className="row small" style={{ gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={Boolean(s.background)}
                    onChange={(e) => setStep(i, { background: e.target.checked })}
                  />
                  {t('Runs on its own (the cook can go on meanwhile)')}
                </label>
              ) : null}
            </div>
            <MediaList
              items={s.media}
              onRemove={(m) => setStep(i, { media: s.media.filter((_, n) => n !== m) })}
            />
            <UploadButton
              onFiles={(f) =>
                upload(f, (m) =>
                  setForm((cur) =>
                    cur
                      ? {
                          ...cur,
                          steps: cur.steps.map((x) =>
                            x.id === s.id ? { ...x, media: [...x.media, ...m] } : x,
                          ),
                        }
                      : cur,
                  ),
                )
              }
            />
          </div>
        ))}
        <button
          type="button"
          className="btn ghost"
          onClick={() =>
            set({
              steps: [
                ...form.steps,
                {
                  id: stepId(),
                  title: '',
                  text: '',
                  timerSeconds: null,
                  background: false,
                  media: [],
                },
              ],
            })
          }
        >
          + {t('Add a step')}
        </button>
      </section>

      <div
        className={dirty ? 'save-bar dirty' : 'save-bar'}
        style={{ position: 'sticky', bottom: 8 }}
      >
        <span className="save-state">
          {uploading
            ? `⏳ ${t('Uploading {n}…', { n: uploading })}`
            : dirty
              ? `● ${t('Not saved yet')}`
              : `✓ ${t('Saved')}`}
        </span>
        <button
          className="btn"
          disabled={busy || uploading > 0 || !form.productId}
          onClick={() => void save()}
          data-testid="save-recipe"
        >
          {busy ? t('Saving…') : t('Save recipe')}
        </button>
        {id ? (
          <button
            type="button"
            className="btn ghost"
            onClick={() => router.push(`/app/recipes/${id}`)}
          >
            {t('Open')}
          </button>
        ) : null}
        {id ? (
          <button type="button" className="btn ghost danger" onClick={() => void remove()}>
            {t('Delete')}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Photos and videos from the phone (camera or gallery). */
function UploadButton({ onFiles }: { onFiles: (files: FileList | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
        multiple
        hidden
        onChange={(e) => {
          onFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <button
        type="button"
        className="btn ghost small-btn"
        style={{ alignSelf: 'flex-start' }}
        onClick={() => input.current?.click()}
      >
        📷 {t('Add photos or videos')}
      </button>
    </>
  );
}
