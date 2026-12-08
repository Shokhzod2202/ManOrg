'use client';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, get, patch, post } from '../lib/api';
import { t } from '../lib/i18n';
import { codeCandidates, pictureFiles, type PictureFile } from '../lib/picture-files';
import { ErrorNote } from './ui';

/** What this sheet needs of a product. */
export interface PictureProduct {
  id: string;
  name: string;
  productCode: string | null;
  imageUrl: string | null;
  version: number;
}

const MAX_BYTES = 5 * 1024 * 1024;

type Row = PictureFile & {
  key: number;
  preview: string;
  product: PictureProduct | null;
  /** Why the file cannot be used: no product, too big, or another file has that product. */
  problem: 'no_product' | 'too_big' | 'duplicate' | null;
  code: string;
  on: boolean;
  result: 'saved' | 'failed' | null;
  error?: string;
};

/** Products for the codes, in chunks the list endpoint accepts. */
async function productsFor(codes: string[]): Promise<Map<string, PictureProduct>> {
  const found = new Map<string, PictureProduct>();
  for (let i = 0; i < codes.length; i += 100) {
    const chunk = codes.slice(i, i + 100);
    const page = await get<{ items: PictureProduct[] }>(
      `/market/products?limit=100&codes=${encodeURIComponent(chunk.join(','))}`,
    );
    for (const p of page.items) if (p.productCode) found.set(p.productCode, p);
  }
  return found;
}

export function match(files: PictureFile[], found: Map<string, PictureProduct>) {
  const taken = new Set<string>();
  return files.map((f, key): Omit<Row, 'preview'> => {
    const candidates = codeCandidates(f.name);
    const code = candidates.find((c) => found.has(c));
    const product = code ? found.get(code)! : null;
    let problem: Row['problem'] = null;
    if (!product) problem = 'no_product';
    else if (f.blob.size > MAX_BYTES) problem = 'too_big';
    else if (taken.has(product.id)) problem = 'duplicate';
    if (product && !problem) taken.add(product.id);
    return {
      ...f,
      key,
      product,
      problem,
      code: code ?? candidates[0] ?? f.name,
      // A product's current picture is only replaced when the person ticks it.
      on: !problem && !product?.imageUrl,
      result: null,
    };
  });
}

/**
 * Decided 2026-12-08 (owner): pictures for many products at once. Choose a ZIP or several photos;
 * each is matched to a product by the code in its file name. Nothing is saved until "Save".
 * Each picture is uploaded and set on its product with the product's version, like editing the
 * product by hand, so every change is audited.
 */
export function BulkPictures({
  onDone,
  onClose,
}: {
  onDone: (changed: number) => void;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  useEffect(() => () => rows?.forEach((r) => URL.revokeObjectURL(r.preview)), [rows]);

  async function choose(list: FileList | null) {
    if (!list?.length) return;
    setReading(true);
    setError(null);
    setProgress(null);
    try {
      const files = await pictureFiles([...list]);
      if (!files.length) {
        setRows(null);
        setError(t('No JPEG, PNG or WebP pictures found in what you chose.'));
        return;
      }
      const codes = [...new Set(files.flatMap((f) => codeCandidates(f.name)))].slice(0, 2000);
      const found = await productsFor(codes);
      setRows(match(files, found).map((r) => ({ ...r, preview: URL.createObjectURL(r.blob) })));
    } catch (e) {
      setRows(null);
      setError(
        e instanceof ApiError ? e.message : t('Could not read the file. Choose a ZIP or photos.'),
      );
    } finally {
      setReading(false);
    }
  }

  const chosen = useMemo(() => rows?.filter((r) => r.on && r.result !== 'saved') ?? [], [rows]);
  const usable = rows?.filter((r) => !r.problem) ?? [];
  const replacing = chosen.filter((r) => r.product?.imageUrl).length;
  const unmatched = rows?.filter((r) => r.problem).length ?? 0;

  const setRow = (key: number, next: Partial<Row>) =>
    setRows((rs) => rs?.map((r) => (r.key === key ? { ...r, ...next } : r)) ?? null);

  async function saveOne(r: Row) {
    const form = new FormData();
    form.set('file', r.blob, r.name);
    const img = await post<{ imageKey: string }>('/market/product-images', form);
    const send = (version: number) =>
      patch<PictureProduct>(
        `/market/products/${r.product!.id}`,
        { imageKey: img.imageKey },
        { ifMatch: version },
      );
    try {
      return await send(r.product!.version);
    } catch (e) {
      // Someone changed the product meanwhile: read it again; the picture is the only change.
      if (!(e instanceof ApiError) || e.status !== 409) throw e;
      const now = await get<PictureProduct>(`/market/products/${r.product!.id}`);
      return send(now.version);
    }
  }

  async function save() {
    setSaving(true);
    let saved = 0;
    const todo = chosen;
    setProgress({ done: 0, total: todo.length });
    for (const r of todo) {
      try {
        const p = await saveOne(r);
        setRow(r.key, { result: 'saved', product: { ...r.product!, ...p } });
        saved++;
      } catch (e) {
        setRow(r.key, {
          result: 'failed',
          error: e instanceof ApiError ? e.message : t('Something went wrong. Try again.'),
        });
      }
      setProgress((p) => p && { ...p, done: p.done + 1 });
    }
    setSaving(false);
    if (saved) onDone(saved);
  }

  const savedCount = rows?.filter((r) => r.result === 'saved').length ?? 0;
  const failed = rows?.filter((r) => r.result === 'failed').length ?? 0;

  return (
    <div className="card stack" data-testid="bulk-pictures">
      <h3 style={{ margin: 0 }}>{t('Upload pictures')}</h3>
      <span className="muted small">
        {t('Name each photo with its product code, like 10040.jpg. A ZIP works too.')}
      </span>
      <label className="btn ghost" style={{ display: 'inline-flex', alignSelf: 'flex-start' }}>
        {reading ? t('Reading…') : rows ? t('Choose other files') : t('Choose ZIP or photos')}
        <input
          type="file"
          multiple
          hidden
          accept=".zip,application/zip,image/jpeg,image/png,image/webp"
          data-testid="bulk-files"
          disabled={reading || saving}
          onChange={(e) => {
            void choose(e.target.files);
            e.target.value = '';
          }}
        />
      </label>
      <ErrorNote error={error} />
      {rows ? (
        <>
          <b data-testid="bulk-summary">
            {t('{n} of {total} pictures match a product', {
              n: usable.length,
              total: rows.length,
            })}
          </b>
          <div className="stack" style={{ gap: 8 }} data-testid="bulk-rows">
            {rows.map((r) => (
              <label
                key={r.key}
                className="row"
                style={{ gap: 10, alignItems: 'center', flexWrap: 'nowrap' }}
                data-testid="bulk-row"
              >
                <input
                  type="checkbox"
                  checked={r.on}
                  disabled={Boolean(r.problem) || saving || r.result === 'saved'}
                  onChange={(e) => setRow(r.key, { on: e.target.checked })}
                  aria-label={r.name}
                />
                <span className="product-card-pic" style={{ width: 48, height: 52, flex: 'none' }}>
                  <img src={r.preview} alt="" />
                </span>
                <span className="stack" style={{ gap: 2, minWidth: 0, flex: 1 }}>
                  <b className="bulk-clip">{r.product ? r.product.name : r.name}</b>
                  <span className="muted small bulk-clip">
                    {r.name}
                    {r.product ? ` · ${r.code}` : ''}
                  </span>
                  {r.problem ? (
                    <span className="small bad-text">
                      {r.problem === 'no_product'
                        ? t('No product with code {code}', { code: r.code })
                        : r.problem === 'too_big'
                          ? t('Over 5 MB. Use a smaller picture.')
                          : t('Another file is already for this product.')}
                    </span>
                  ) : r.result === 'saved' ? (
                    <span className="small ok-text">{t('Saved')}</span>
                  ) : r.result === 'failed' ? (
                    <span className="small bad-text">{r.error}</span>
                  ) : r.product?.imageUrl ? (
                    <span className="small warn-text">{t('Replaces its current picture')}</span>
                  ) : (
                    <span className="muted small">{t('New picture')}</span>
                  )}
                </span>
                {r.product?.imageUrl && !r.result && !r.problem ? (
                  <span
                    className="product-card-pic"
                    style={{ width: 36, height: 40, flex: 'none', opacity: 0.7 }}
                    title={t('Current picture')}
                  >
                    <img src={r.product.imageUrl} alt={t('Current picture')} />
                  </span>
                ) : null}
              </label>
            ))}
          </div>
          {unmatched ? (
            <span className="muted small">
              {unmatched === 1
                ? t('1 file is left out. Rename it to a product code and choose again.')
                : t('{n} files are left out. Rename them to a product code and choose again.', {
                    n: unmatched,
                  })}
            </span>
          ) : null}
          {replacing ? (
            <span className="small warn-text" data-testid="bulk-replacing">
              {replacing === 1
                ? t('1 product will lose its current picture.')
                : t('{n} products will lose their current picture.', { n: replacing })}
            </span>
          ) : null}
          {progress ? (
            <span className="small" data-testid="bulk-progress">
              {saving
                ? t('Saving {n} of {total}…', {
                    n: Math.min(progress.done + 1, progress.total),
                    total: progress.total,
                  })
                : savedCount === 1
                  ? t('1 picture saved')
                  : t('{n} pictures saved', { n: savedCount })}
              {failed ? ` · ${t('{n} failed', { n: failed })}` : ''}
            </span>
          ) : null}
          {!saving && savedCount && !chosen.length ? (
            <button className="ghost" onClick={onClose} data-testid="bulk-done">
              {t('Done')}
            </button>
          ) : (
            <button
              disabled={saving || !chosen.length}
              onClick={() => void save()}
              data-testid="bulk-save"
            >
              {saving
                ? t('Saving…')
                : failed && chosen.every((r) => r.result === 'failed')
                  ? t('Try again')
                  : chosen.length === 1
                    ? t('Save 1 picture')
                    : t('Save {n} pictures', { n: chosen.length })}
            </button>
          )}
        </>
      ) : null}
    </div>
  );
}
