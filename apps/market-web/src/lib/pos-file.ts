/**
 * Decided 2026-12-30 (docs/decisions/2026-12-30-pos-sales-file.md): reads the sales file a kiosk or
 * POS back office gives, on the phone or PC itself; the file is never uploaded. It reads .xlsx,
 * .csv and text (also in the older Korean encoding), the "Excel" files that are really a web page,
 * and cells pasted from a spreadsheet.
 */
export class PosFileError extends Error {
  constructor(readonly code: 'OLD_EXCEL' | 'UNREADABLE' | 'EMPTY') {
    super(code);
  }
}

const starts = (b: Uint8Array, ...sig: number[]) => sig.every((v, i) => b[i] === v);

export async function readPosFile(bytes: Uint8Array): Promise<string[][]> {
  // Excel 97–2003: a format of its own, which no browser reads.
  if (starts(bytes, 0xd0, 0xcf, 0x11, 0xe0)) throw new PosFileError('OLD_EXCEL');
  const rows = starts(bytes, 0x50, 0x4b) ? await readXlsx(bytes) : parseText(decodeText(bytes));
  if (!rows.length) throw new PosFileError('EMPTY');
  return rows;
}

/** UTF-8 when it is, else the encoding Korean Windows programs save in. */
export function decodeText(bytes: Uint8Array): string {
  if (starts(bytes, 0xff, 0xfe)) return new TextDecoder('utf-16le').decode(bytes);
  if (starts(bytes, 0xfe, 0xff)) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('euc-kr').decode(bytes);
  }
}

const tidy = (rows: string[][]) =>
  rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''));

export function parseText(text: string): string[][] {
  return /<t[dh][\s>]/i.test(text) ? parseHtml(text) : parseCsv(text);
}

/** Tabs, commas or semicolons, whichever the first lines use most; quotes as spreadsheets do. */
export function parseCsv(text: string): string[][] {
  const head = text.split(/\r?\n/).slice(0, 20).join('\n');
  const count = (c: string) => head.split(c).length;
  const sep = ['\t', ',', ';'].reduce((a, b) => (count(b) > count(a) ? b : a));
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (c === sep || c === '\n') {
      row.push(cell);
      cell = '';
      if (c === '\n') {
        rows.push(row);
        row = [];
      }
    } else if (c !== '\r') cell += c;
  }
  row.push(cell);
  rows.push(row);
  return tidy(rows);
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};
function unescape(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? all;
    const n = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
  });
}

function parseHtml(text: string): string[][] {
  return tidy(
    [...text.matchAll(/<tr[\s>][\s\S]*?(?=<tr[\s>]|<\/table|$)/gi)].map((r) =>
      [...r[0].matchAll(/<t[dh]([^>]*)>([\s\S]*?)(?=<\/t[dh]|<t[dh][\s>]|<\/tr|$)/gi)].flatMap(
        (c) => {
          const span = Number(/colspan\s*=\s*["']?(\d+)/i.exec(c[1]!)?.[1] ?? 1);
          const value = unescape(c[2]!.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ');
          return [value, ...Array<string>(Math.min(Math.max(span, 1), 50) - 1).fill('')];
        },
      ),
    ),
  );
}

// ---- .xlsx: a zip of XML files ----

/** More than this unpacked is not a store's sales file. */
const MAX_UNPACKED = 60_000_000;

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_UNPACKED) throw new PosFileError('UNREADABLE');
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function zipEntries(b: Uint8Array): Map<string, () => Promise<string>> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let end = b.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new PosFileError('UNREADABLE');
  const files = new Map<string, () => Promise<string>>();
  let at = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (v.getUint32(at, true) !== 0x02014b50) throw new PosFileError('UNREADABLE');
    const method = v.getUint16(at + 10, true);
    const size = v.getUint32(at + 20, true);
    const nameLength = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(b.subarray(at + 46, at + 46 + nameLength));
    files.set(name.replace(/^\//, ''), async () => {
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const data = b.subarray(start, start + size);
      return new TextDecoder().decode(method === 0 ? data : await inflate(data));
    });
    at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return files;
}

const texts = (xml: string) =>
  [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)</g)]
    .map((m) => unescape(m[1]!))
    .join('');

const columnOf = (ref: string) =>
  [...ref.replace(/\d+$/, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

async function readXlsx(bytes: Uint8Array): Promise<string[][]> {
  try {
    const files = zipEntries(bytes);
    const shared = await files.get('xl/sharedStrings.xml')?.();
    const strings = shared
      ? [...shared.matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => texts(m[1]!))
      : [];
    const sheets = [...files.keys()]
      .filter((f) => /^xl\/worksheets\/[^/]+\.xml$/.test(f))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    // The first sheet with a table on it; a cover page has a few cells only.
    let best: string[][] = [];
    for (const s of sheets) {
      const rows = sheetRows(await files.get(s)!(), strings);
      if (rows.length > best.length) best = rows;
      if (rows.length > 3) break;
    }
    return best;
  } catch (e) {
    throw e instanceof PosFileError ? e : new PosFileError('UNREADABLE');
  }
}

function sheetRows(xml: string, strings: string[]): string[][] {
  return tidy(
    [...xml.matchAll(/<(?:\w+:)?row[\s>][\s\S]*?<\/(?:\w+:)?row>/g)].map((r) => {
      const row: string[] = [];
      for (const c of r[0].matchAll(
        /<(?:\w+:)?c((?:\s[^>]*?)?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g,
      )) {
        const ref = /\sr="([A-Z]+\d+)"/.exec(c[1]!)?.[1];
        const type = /\st="(\w+)"/.exec(c[1]!)?.[1];
        const raw = /<(?:\w+:)?v(?:\s[^>]*)?>([^<]*)</.exec(c[2] ?? '')?.[1] ?? '';
        const at = ref ? columnOf(ref) : row.length;
        if (at > 200) continue;
        while (row.length < at) row.push('');
        row[at] =
          type === 's'
            ? (strings[Number(raw)] ?? '')
            : type === 'inlineStr'
              ? texts(c[2] ?? '')
              : unescape(raw);
      }
      return row;
    }),
  );
}
