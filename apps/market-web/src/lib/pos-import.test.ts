import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodeText, parseCsv, parseText, type PosFileError, readPosFile } from './pos-file';
import {
  batches,
  type CheckDay,
  guessColumns,
  PER_CALL,
  planDays,
  readSales,
  toCheck,
  toDay,
  toHour,
  toNumber,
} from './pos-import';

const utf8 = (s: string) => new TextEncoder().encode(s);
/** 상품명,수량 / 콜라,3 as a Korean Windows program saves it. */
const EUC_KR = new Uint8Array([
  0xbb, 0xf3, 0xc7, 0xb0, 0xb8, 0xed, 0x2c, 0xbc, 0xf6, 0xb7, 0xae, 0x0a, 0xc4, 0xdd, 0xb6, 0xf3,
  0x2c, 0x33,
]);

/** A small zip, packed or not, as spreadsheets write them. */
function zip(files: Record<string, string>, packed = true): Uint8Array {
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text);
    const data = packed ? deflateRawSync(raw) : raw;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(packed ? 8 : 0, 8);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(packed ? 8 : 0, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(local, Buffer.from(name), data);
    index.push(entry, Buffer.from(name));
    at += 30 + name.length + data.length;
  }
  const dir = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, dir, end]));
}
const SHEET = `<worksheet><sheetData>
<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="inlineStr"><is><t>수량</t></is></c></row>
<row r="2"><c r="A2" s="3"><v>46357.5</v></c><c r="B2" t="s"><v>2</v></c><c r="C2" s="1"/><c r="D2"><v>3</v></c></row>
</sheetData></worksheet>`;
const STRINGS =
  '<sst><si><t>판매일자</t></si><si><t>상품명</t></si><si><r><t>Tea &amp; </t></r><r><t>mint</t></r><rPh sb="0" eb="1"><t>x</t></rPh></si></sst>';

describe('reading the file', () => {
  it('reads commas, tabs, semicolons and quotes', () => {
    expect(parseCsv('a,b\r\n"1,200","say ""hi"""\n\n')).toEqual([
      ['a', 'b'],
      ['1,200', 'say "hi"'],
    ]);
    expect(parseCsv('a\tb, c\n1\t2')).toEqual([
      ['a', 'b, c'],
      ['1', '2'],
    ]);
    expect(parseCsv('a;b\n1;2')[1]).toEqual(['1', '2']);
  });
  it('reads the older Korean encoding and a byte-order mark', () => {
    expect(parseText(decodeText(EUC_KR))).toEqual([
      ['상품명', '수량'],
      ['콜라', '3'],
    ]);
    expect(decodeText(utf8('\ufeffa'))).toBe('a');
  });
  it('reads an "Excel" file that is a web page', () => {
    const page =
      '<html><table><tr><th colspan=2>상품&nbsp;명</th><th>수량</th></tr><tr><td>Tea &amp; mint<td>x</td><td>1,200</td></tr></table>';
    expect(parseText(page)).toEqual([
      ['상품 명', '', '수량'],
      ['Tea & mint', 'x', '1,200'],
    ]);
  });
  it.each([true, false])('reads .xlsx (packed: %s)', async (packed) => {
    const rows = await readPosFile(
      zip({ 'xl/sharedStrings.xml': STRINGS, 'xl/worksheets/sheet1.xml': SHEET }, packed),
    );
    expect(rows).toEqual([
      ['판매일자', '상품명', '', '수량'],
      ['46357.5', 'Tea & mint', '', '3'],
    ]);
    const g = guessColumns(rows);
    expect(readSales(rows, g.header, g.columns, '').sales).toEqual([
      { day: '2026-12-01', hour: '12', name: 'Tea & mint', quantity: 3, amount: null },
    ]);
  });
  it('says when it cannot', async () => {
    const code = (b: Uint8Array) => readPosFile(b).catch((e: PosFileError) => e.code);
    expect(await code(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1]))).toBe('OLD_EXCEL');
    expect(await code(new Uint8Array([0x50, 0x4b, 3, 4]))).toBe('UNREADABLE');
    expect(await code(utf8(' \n'))).toBe('EMPTY');
  });
});

describe('which column is which', () => {
  it('finds Korean headings under a title, and never takes a discount for the money', () => {
    const rows = parseCsv(
      '상품별 매출현황\n기간,2026-12-01 ~ 2026-12-02\n' +
        '영업일자,상품코드,바코드,상품명,판매수량,총매출액,할인금액,실매출액,부가세\n' +
        '2026-12-01,A1,8801234567893,콜라,3,6000,500,5500,500',
    );
    expect(guessColumns(rows)).toEqual({
      header: 2,
      columns: {
        day: 0,
        time: -1,
        barcode: 2,
        code: 1,
        name: 3,
        quantity: 4,
        amount: 7,
        price: -1,
      },
    });
  });
  it('finds English and Russian headings', () => {
    expect(
      guessColumns([['Date', 'Time', 'Item name', 'Qty', 'Unit price', 'Total']]).columns,
    ).toEqual({
      day: 0,
      time: 1,
      barcode: -1,
      code: -1,
      name: 2,
      quantity: 3,
      amount: 5,
      price: 4,
    });
    expect(guessColumns([['Дата', 'Товар', 'Кол-во', 'Сумма']]).columns).toMatchObject({
      day: 0,
      name: 1,
      quantity: 2,
      amount: 3,
    });
  });
  it('guesses nothing without headings', () => {
    expect(guessColumns([['8801234567893', '3', '6000']]).header).toBe(-1);
  });
});

describe('reading one cell', () => {
  it.each([
    ['2026-12-01', '2026-12-01', null],
    ['2026.12.1 14:05', '2026-12-01', '14'],
    ['2026년 12월 1일', '2026-12-01', null],
    ['20261201', '2026-12-01', null],
    ['20261201140533', '2026-12-01', '14'],
    ['26/12/01', '2026-12-01', null],
    ['2026-12-01 오후 2:05', '2026-12-01', '14'],
    ['2026-12-01T09:00:00', '2026-12-01', '09'],
    ['46357', '2026-12-01', null],
  ])('%s is %s', (text, day, hour) => expect(toDay(text)).toEqual({ day, hour }));
  it.each(['2026-02-30', '합계', '', '8801234567893'])('%s is no day', (s) =>
    expect(toDay(s)).toBeNull(),
  );
  it('reads hours and numbers', () => {
    expect(['14시', '9', '오전 12:10', '14~15', '0.5', '99'].map(toHour)).toEqual([
      '14',
      '09',
      '00',
      '14',
      '12',
      null,
    ]);
    expect(['₩1,200', '(3)', '-3', '3.0', '5개', 'x', ''].map(toNumber)).toEqual([
      1200,
      -3,
      -3,
      3,
      5,
      null,
      null,
    ]);
  });
});

const FILE = `날짜,바코드,상품명,수량,금액
2026-12-01,111,Cola,3,10000
,111,Cola,2,4000
2026-12-01,222,Cola box,1,9000
2026-12-01,,Mystery,1,700
2026-12-01,8.80E+12,Bread,2,
합계,,,9,23700
2026-12-02,111,Cola,2,4000
2026-12-02,111,Cola,-1,-2000
2026-12-02,,Bread,1,3000
2026-12-02,,Bread,-1,-3000
2026-12-03,111,Cola,1.5,3000
2026-12-03,111,Cola,1,2000`;
const rows = parseCsv(FILE);
const g = guessColumns(rows);
const { sales, skipped } = readSales(rows, g.header, g.columns, '');
const asked = toCheck(sales);
const known: Record<string, object> = {
  '111': { productId: 'cola', name: 'Cola', unitsPerScan: 1 },
  '222': { productId: 'cola', name: 'Cola', unitsPerScan: 6 },
  Bread: { productId: 'bread', name: 'Bread', unitsPerScan: 1 },
};
const check = (days: Partial<CheckDay>[] = []) => ({
  today: '2026-12-03',
  items: asked.items.map((i) => ({
    productId: null,
    reason: 'unknown' as const,
    ...known[i.barcode ?? i.name!],
  })),
  days: asked.days.map((day) => ({
    day,
    parts: 0,
    productIds: [],
    importedAt: null,
    otherUnits: 0,
    appUnits: 0,
    ...days.find((d) => d.day === day),
  })),
});

describe('what to record', () => {
  it('carries a date down, leaves totals out and never trusts a spoilt barcode', () => {
    expect(sales[1]).toMatchObject({ day: '2026-12-01', quantity: 2 });
    expect(sales).toHaveLength(10);
    expect(skipped).toBe(1);
    expect(asked.items).toContainEqual({ name: 'Bread' });
  });
  it('adds a day up to the won, box barcodes as units', () => {
    const [d1] = planDays(sales, check());
    expect(d1).toMatchObject({ state: 'new', key: 'pos-2026-12-01', units: 13, total: 23000 });
    expect(d1!.unpriced).toBe(2);
    // 23,000 won for 11 colas: the total stays exact.
    expect(d1!.lines.filter((l) => l.productId === 'cola')).toEqual([
      { productId: 'cola', quantity: 1, unitPrice: 2090, soldAt: '2026-12-01' },
      { productId: 'cola', quantity: 10, unitPrice: 2091, soldAt: '2026-12-01' },
    ]);
    expect(d1!.left).toEqual([{ label: 'Mystery', quantity: 1, amount: 700, reason: 'unknown' }]);
  });
  it('takes returns off that day, and leaves today out', () => {
    const [, d2, d3] = planDays(sales, check());
    expect(d2!.lines).toEqual([
      { productId: 'cola', quantity: 1, unitPrice: 2000, soldAt: '2026-12-02' },
    ]);
    expect(d2!.left).toEqual([{ label: 'Bread', quantity: 0, amount: 0, reason: 'returned' }]);
    expect(d3!.state).toBe('today');
  });
  it('records only what an earlier import left out, under the next key', () => {
    const was = (productIds: string[]) =>
      planDays(sales, check([{ day: '2026-12-01', parts: 1, productIds }]))[0]!;
    expect(was(['cola'])).toMatchObject({ state: 'rest', key: 'pos-2026-12-01-2', units: 2 });
    expect(was(['cola', 'bread'])).toMatchObject({ state: 'in', units: 0 });
  });
  it('keeps the hours when the file has them', () => {
    const r = parseCsv(
      'date,time,name,qty,total\n2026-12-01,14:05,A,1,100\n2026-12-01,15:00,A,1,100',
    );
    const c = guessColumns(r);
    const s = readSales(r, c.header, c.columns, '').sales;
    const [d] = planDays(s, {
      today: '2026-12-30',
      items: [{ productId: 'a', name: 'A', unitsPerScan: 1 }],
      days: [],
    });
    expect(d!.lines.map((l) => l.soldAt)).toEqual(['2026-12-01 14:00', '2026-12-01 15:00']);
  });
  it('splits a big day into numbered parts, one item never across two', () => {
    const [d] = planDays(sales, check());
    const lines = Array.from({ length: PER_CALL + 10 }, (_, i) => ({
      productId: `p${Math.floor(i / 2)}`,
      quantity: 1,
      soldAt: '2026-12-01',
    }));
    const b = batches({ ...d!, key: 'pos-2026-12-01-2', lines });
    expect(b.map((x) => x.key)).toEqual(['pos-2026-12-01-2', 'pos-2026-12-01-3']);
    expect(b[0]!.lines).toHaveLength(PER_CALL);
    expect(b[1]!.lines[0]!.productId).toBe(`p${PER_CALL / 2}`);
  });
});
