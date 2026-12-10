'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AiPrompt } from './ai-prompt';
import { PICTURES_PROMPT } from '../lib/ai-prompts';
import { ApiError, get, patch, post } from '../lib/api';
import { t } from '../lib/i18n';
import {
  clipboardPictures,
  codeCandidates,
  MAX_PICTURE_BYTES,
  pastedPictures,
  pictureFiles,
  type PictureFile,
  shrinkPicture,
} from '../lib/picture-files';
import { ErrorNote } from './ui';

/** What this sheet needs of a product. */
export interface PictureProduct {
  id: string;
  name: string;
  productCode: string | null;
  imageUrl: string | null;
  version: number;
  barcodes?: { barcode: string }[];
}

const MAX_BYTES = MAX_PICTURE_BYTES;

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

/** Products for the codes (product codes or barcodes), in chunks the list endpoint accepts. */
async function productsFor(codes: string[]): Promise<Map<string, PictureProduct>> {
  const found = new Map<string, PictureProduct>();
  for (let i = 0; i < codes.length; i += 100) {
    const chunk = codes.slice(i, i + 100);
    const page = await get<{ items: PictureProduct[] }>(
      `/market/products?limit=100&codes=${encodeURIComponent(chunk.join(','))}`,
    );
    for (const p of page.items) {
      // Decided 2026-12-10 (owner): a photo may be named with a barcode when the product has no
      // product code; the product code wins when both are on the list.
      for (const b of p.barcodes ?? []) if (!found.has(b.barcode)) found.set(b.barcode, p);
      if (p.productCode) found.set(p.productCode, p);
    }
  }
  return found;
}

/**
 * Matches files to products by the code in their names. `taken` holds products that pictures
 * already on the list are for; `start` is the first key (pasting adds to the list).
 */
export function match(
  files: PictureFile[],
  found: Map<string, PictureProduct>,
  taken = new Set<string>(),
  start = 0,
) {
  return files.map((f, i): Omit<Row, 'preview'> => {
    const key = start + i;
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

  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  /** Reads pictures in: chosen files replace the list, pasted ones are added to it. */
  const add = useCallback(async (read: () => Promise<PictureFile[]>, append: boolean) => {
    setReading(true);
    setError(null);
    setProgress(null);
    try {
      const files = await Promise.all((await read()).map(shrinkPicture));
      if (!files.length) {
        if (!append) setRows(null);
        setError(
          append
            ? t('No picture to paste. Copy a photo first, then tap Paste.')
            : t('No JPEG, PNG or WebP pictures found in what you chose.'),
        );
        return;
      }
      const codes = [...new Set(files.flatMap((f) => codeCandidates(f.name)))].slice(0, 2000);
      const found = await productsFor(codes);
      const before = append ? (rowsRef.current ?? []) : [];
      const taken = new Set(
        before.filter((r) => r.product && !r.problem).map((r) => r.product!.id),
      );
      const start = before.reduce((n, r) => Math.max(n, r.key + 1), 0);
      const next = match(files, found, taken, start).map((r) => ({
        ...r,
        preview: URL.createObjectURL(r.blob),
      }));
      setRows([...before, ...next]);
    } catch (e) {
      if (!append) setRows(null);
      setError(
        e instanceof ApiError
          ? e.message
          : append
            ? t('Could not read the clipboard. Allow pasting, or choose the files instead.')
            : t('Could not read the file. Choose a ZIP or photos.'),
      );
    } finally {
      setReading(false);
    }
  }, []);

  function choose(list: FileList | null) {
    if (!list?.length) return;
    const files = [...list];
    void add(() => pictureFiles(files), false);
  }

  /** Pasted names: pasted-1, pasted-2… counting on from what is on the list. */
  const nextPasted = () =>
    (rowsRef.current ?? []).filter((r) => r.name.startsWith('pasted-')).length + 1;

  // Decided 2026-12-10 (owner): Paste works too, from the button or Ctrl+V / Paste anywhere.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = pastedPictures(e.clipboardData, nextPasted());
      if (!files.length) return;
      e.preventDefault();
      void add(async () => files, true);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [add]);

  /** A picture with no matching code: the person types the product's code. */
  async function setCode(key: number, code: string) {
    const c = code.trim();
    if (!c) return;
    setRow(key, { code: c, error: undefined });
    try {
      const product = (await productsFor([c])).get(c) ?? null;
      setRows(
        (rs) =>
          rs?.map((r) => {
            if (r.key !== key) return r;
            const taken = rs.some(
              (o) => o.key !== key && o.product?.id === product?.id && !o.problem,
            );
            const problem: Row['problem'] = !product
              ? 'no_product'
              : r.blob.size > MAX_BYTES
                ? 'too_big'
                : taken
                  ? 'duplicate'
                  : null;
            return { ...r, code: c, product, problem, on: !problem && !product?.imageUrl };
          }) ?? null,
      );
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('Something went wrong. Try again.'));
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
        {t(
          'Name each photo with its product code (or its barcode if it has no code), like 10040.jpg. A ZIP works too.',
        )}{' '}
        {t('Or copy photos and tap Paste, then type each one’s product code.')}
      </span>
      <AiPrompt
        title={t('Let your AI assistant make the pictures from a catalog PDF')}
        intro={t(
          'Copy this prompt, give your assistant the supplier’s catalog PDF, then upload the ZIP it hands back here.',
        )}
        prompt={PICTURES_PROMPT}
        testId="ai-pictures"
        open
      />
      <div className="row">
        <label className="btn ghost" style={{ display: 'inline-flex' }}>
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
        <button
          type="button"
          className="ghost"
          disabled={reading || saving}
          onClick={() => void add(() => clipboardPictures(nextPasted()), true)}
          data-testid="bulk-paste"
        >
          {t('Paste')}
        </button>
      </div>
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
                  {r.problem === 'no_product' && !r.result ? (
                    <CodeBox
                      name={r.name}
                      code={
                        r.name.startsWith('pasted-') && r.code === r.name.replace(/\.[^.]+$/, '')
                          ? ''
                          : r.code
                      }
                      onCode={(c) => void setCode(r.key, c)}
                    />
                  ) : null}
                  {r.problem ? (
                    <span className="small bad-text">
                      {r.problem === 'no_product'
                        ? r.name.startsWith('pasted-') && r.code === r.name.replace(/\.[^.]+$/, '')
                          ? t('Type its product code or barcode')
                          : t('No product with code {code}', { code: r.code })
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
                ? t('1 file is left out. Type its product code, or rename it and choose again.')
                : t(
                    '{n} files are left out. Type their product codes, or rename them and choose again.',
                    {
                      n: unmatched,
                    },
                  )}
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

/** Where the person types the code of a picture that matched no product. */
function CodeBox({
  name,
  code,
  onCode,
}: {
  name: string;
  code: string;
  onCode: (code: string) => void;
}) {
  const [value, setValue] = useState(code);
  return (
    <input
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onCode(value);
        }
      }}
      onBlur={() => value.trim() && value.trim() !== code && onCode(value)}
      placeholder={t('Product code')}
      aria-label={t('Product code for {name}', { name })}
      autoCapitalize="none"
      autoCorrect="off"
      enterKeyHint="done"
      style={{ minWidth: 0, padding: '6px 10px' }}
      data-testid="bulk-code"
    />
  );
}
