import { resolve } from 'node:path';
import PDFDocument from 'pdfkit';

/**
 * Decided 2026-12-08 (owner): an invoice is downloaded as an A4 PDF, laid out like a printed
 * invoice: the supplier at the top, who it is billed to, the delivered lines, the totals and what
 * is still due. The font is embedded (only the characters used), so Korean, Uzbek and Cyrillic
 * names show as typed.
 */

const FONTS = resolve(__dirname, '../../assets/fonts');
export type InvoiceLang = 'en' | 'ko' | 'uz' | 'ru';

export interface InvoiceParty {
  name: string;
  address?: string | null;
  phone?: string | null;
  businessNumber?: string | null;
}

export interface InvoiceData {
  number: string;
  deliveryDate: string;
  status: string;
  supplier: InvoiceParty;
  billTo: InvoiceParty;
  lines: {
    productName: string;
    deliveredQuantity: number;
    unitPrice: number | null;
    lineValue: number | null;
  }[];
  totalValue: number;
  /** Null for someone who may not see payments: the PDF then leaves out paid and due. */
  paidValue: number | null;
  remainingValue: number | null;
  issuedAt: Date;
}

const WORDS = {
  en: {
    invoice: 'INVOICE',
    number: 'Invoice no.',
    delivered: 'Delivery date',
    issued: 'Issued',
    status: 'Status',
    billTo: 'Bill to',
    bizNo: 'Business no.',
    tel: 'Tel.',
    no: 'No.',
    item: 'Item',
    qty: 'Qty',
    unit: 'Unit price',
    amount: 'Amount',
    lines: '{n} {items} · {p} {pieces}',
    total: 'Total',
    paid: 'Paid (confirmed)',
    due: 'Balance due',
    note: 'Charged for the quantities actually delivered, at the prices on the delivery day. Payments count once {name} confirms them.',
    correction:
      'A correction was asked for this delivery. The amounts may change once it is settled.',
    page: 'Page {n} of {t}',
    paidState: 'Paid',
    partPaid: 'Part paid',
    unpaid: 'Unpaid',
    toApprove: 'To approve',
    correctionAsked: 'Correction asked',
    noCharge: 'No charge',
    estimate: 'Estimate',
    estimateNote:
      "Estimate from the ordered amounts at today's prices. The invoice follows the amounts actually delivered.",
  },
  ko: {
    invoice: '거래명세서',
    number: '명세서 번호',
    delivered: '배송일',
    issued: '발행일',
    status: '상태',
    billTo: '공급받는 자',
    bizNo: '사업자등록번호',
    tel: '전화',
    no: '번호',
    item: '품목',
    qty: '수량',
    unit: '단가',
    amount: '금액',
    lines: '{n}개 품목 · {p}개',
    total: '합계',
    paid: '결제 (확인됨)',
    due: '미결제 잔액',
    note: '실제 배송된 수량과 배송일의 가격으로 청구됩니다. 결제는 {name}이(가) 확인한 후 반영됩니다.',
    correction: '이 배송에 수정이 요청되었습니다. 처리되면 금액이 바뀔 수 있습니다.',
    page: '{t}쪽 중 {n}쪽',
    paidState: '결제 완료',
    partPaid: '일부 결제',
    unpaid: '미결제',
    toApprove: '승인 대기',
    correctionAsked: '수정 요청됨',
    noCharge: '청구 없음',
    estimate: '견적',
    estimateNote:
      '주문 수량과 오늘 가격으로 계산한 견적입니다. 실제 청구는 배송된 수량으로 합니다.',
  },
  uz: {
    invoice: 'HISOB-FAKTURA',
    number: 'Hisob-faktura №',
    delivered: 'Yetkazilgan sana',
    issued: 'Berilgan sana',
    status: 'Holati',
    billTo: 'Xaridor',
    bizNo: 'STIR',
    tel: 'Tel.',
    no: '№',
    item: 'Mahsulot',
    qty: 'Soni',
    unit: 'Narxi',
    amount: 'Summa',
    lines: '{n} mahsulot · {p} dona',
    total: 'Jami',
    paid: 'Toʻlangan (tasdiqlangan)',
    due: 'Qoldiq qarz',
    note: 'Haqiqatda yetkazilgan miqdor uchun, yetkazilgan kundagi narxlarda hisoblangan. Toʻlovlar {name} tasdiqlagandan keyin hisobga olinadi.',
    correction:
      'Bu yetkazib berish uchun tuzatish soʻralgan. Hal qilingach summalar oʻzgarishi mumkin.',
    page: '{n}/{t}-sahifa',
    paidState: 'Toʻlangan',
    partPaid: 'Qisman toʻlangan',
    unpaid: 'Toʻlanmagan',
    toApprove: 'Tasdiqlash kerak',
    correctionAsked: 'Tuzatish soʻralgan',
    noCharge: 'Toʻlovsiz',
    estimate: 'Taxminiy',
    estimateNote:
      'Buyurtma miqdori va bugungi narxlar boʻyicha taxminiy hisob. Haqiqiy hisob yetkazilgan miqdor boʻyicha boʻladi.',
  },
  // Decided 2026-12-15 (owner): Russian for the whole system.
  ru: {
    invoice: 'СЧЁТ-ФАКТУРА',
    number: 'Счёт №',
    delivered: 'Дата доставки',
    issued: 'Дата выставления',
    status: 'Статус',
    billTo: 'Покупатель',
    bizNo: 'Рег. номер',
    tel: 'Тел.',
    no: '№',
    item: 'Товар',
    qty: 'Кол-во',
    unit: 'Цена',
    amount: 'Сумма',
    lines: 'Товаров: {n} · штук: {p}',
    total: 'Итого',
    paid: 'Оплачено (подтверждено)',
    due: 'К оплате',
    note: 'Рассчитано по фактически доставленному количеству и ценам на день доставки. Платежи учитываются после подтверждения {name}.',
    correction:
      'По этой доставке запрошено исправление. Суммы могут измениться после его рассмотрения.',
    page: 'Стр. {n} из {t}',
    paidState: 'Оплачено',
    partPaid: 'Частично оплачено',
    unpaid: 'Не оплачено',
    toApprove: 'Ждёт подтверждения',
    correctionAsked: 'Запрошено исправление',
    noCharge: 'Без оплаты',
    estimate: 'Предварительно',
    estimateNote:
      'Предварительный расчёт по заказанному количеству и сегодняшним ценам. Итоговый счёт выставляется по доставленному количеству.',
  },
} as const;

type Words = Record<keyof (typeof WORDS)['en'], string>;
const fill = (s: string, v: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ''));

const LOCALE: Record<InvoiceLang, string> = {
  en: 'en-GB',
  ko: 'ko-KR',
  uz: 'uz-Latn-UZ',
  ru: 'ru-RU',
};
const won = (n: number | null) => (n === null ? '—' : `₩${Math.round(n).toLocaleString('en-US')}`);
function dateText(iso: string | Date, lang: InvoiceLang) {
  const d = typeof iso === 'string' ? new Date(`${iso}T00:00:00Z`) : iso;
  return new Intl.DateTimeFormat(LOCALE[lang], {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: typeof iso === 'string' ? 'UTC' : 'Asia/Seoul',
  }).format(d);
}

function stateOf(i: InvoiceData, w: Words): [string, string] | null {
  if (i.status === 'ordered') return [w.estimate, AMBER];
  if (i.status === 'change_requested') return [w.correctionAsked, AMBER];
  if (i.status === 'completed') return [w.toApprove, AMBER];
  if (i.paidValue === null || i.remainingValue === null) return null;
  if (i.totalValue > 0 && i.remainingValue <= 0) return [w.paidState, GREEN];
  if (i.paidValue > 0) return [w.partPaid, AMBER];
  if (i.totalValue === 0) return [w.noCharge, GREY];
  return [w.unpaid, RED];
}

const INK = '#101828';
const MUTED = '#5b6474';
const LINE = '#d9dee7';
const SOFT = '#f3f5f9';
const BRAND = '#2456e6';
const GREEN = '#1f7a35';
const AMBER = '#a15c07';
const RED = '#b42318';
const GREY = '#5b6474';

/** Renders the invoice as A4 PDF bytes. */
export function renderInvoicePdf(i: InvoiceData, lang: InvoiceLang): Promise<Buffer> {
  const w: Words = WORDS[lang];
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 48, bottom: 56, left: 48, right: 48 },
    bufferPages: true,
    info: {
      Title: `${w.invoice} ${i.number}`,
      Author: i.supplier.name,
      Subject: `${i.supplier.name} → ${i.billTo.name}`,
      Creator: 'HAYDAR',
    },
  });
  doc.registerFont('R', resolve(FONTS, 'Pretendard-Regular.otf'));
  doc.registerFont('B', resolve(FONTS, 'Pretendard-Bold.otf'));
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((ok) => doc.on('end', () => ok(Buffer.concat(chunks))));

  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  const width = right - left;
  const bottom = () => doc.page.height - doc.page.margins.bottom;

  // ---- Header: the supplier on the left, the invoice title and number on the right.
  doc.rect(0, 0, doc.page.width, 6).fill(BRAND);
  let y = 44;
  doc
    .font('B')
    .fontSize(18)
    .fillColor(INK)
    .text(i.supplier.name, left, y, { width: width * 0.55 });
  let ly = doc.y + 2;
  doc.font('R').fontSize(9).fillColor(MUTED);
  for (const line of partyLines(i.supplier, w)) {
    doc.text(line, left, ly, { width: width * 0.55 });
    ly = doc.y + 1;
  }
  doc.font('B').fontSize(22).fillColor(BRAND).text(w.invoice, left, y, { width, align: 'right' });
  let ry = doc.y + 4;
  const state = stateOf(i, w);
  for (const [label, value, color] of [
    [w.number, i.number, INK],
    [w.delivered, dateText(i.deliveryDate, lang), INK],
    [w.issued, dateText(i.issuedAt, lang), INK],
    ...(state ? [[w.status, state[0], state[1]] as const] : []),
  ] as const) {
    doc
      .font('R')
      .fontSize(9)
      .fillColor(MUTED)
      .text(label, right - 210, ry, { width: 95 });
    doc
      .font('B')
      .fontSize(9)
      .fillColor(color)
      .text(value, right - 115, ry, {
        width: 115,
        align: 'right',
      });
    ry = doc.y + 3;
  }
  y = Math.max(ly, ry) + 16;
  doc.moveTo(left, y).lineTo(right, y).lineWidth(0.8).strokeColor(LINE).stroke();
  y += 14;

  // ---- Billed to (the supplier is the header above).
  doc
    .font('B')
    .fontSize(8)
    .fillColor(MUTED)
    .text(w.billTo.toUpperCase(), left, y, {
      width: width / 2,
      characterSpacing: 0.6,
    });
  doc
    .font('B')
    .fontSize(11)
    .fillColor(INK)
    .text(i.billTo.name, left, doc.y + 3, { width: width / 2 });
  doc.font('R').fontSize(9).fillColor(MUTED);
  for (const line of partyLines(i.billTo, w)) doc.text(line, left, doc.y + 1, { width: width / 2 });
  y = doc.y + 18;

  // ---- Lines.
  const pieces = i.lines.reduce((n, l) => n + l.deliveredQuantity, 0);
  const cols = [
    { key: 'no', label: w.no, width: 38, align: 'left' as const },
    { key: 'item', label: w.item, width: width - 38 - 55 - 90 - 100, align: 'left' as const },
    { key: 'qty', label: w.qty, width: 55, align: 'right' as const },
    { key: 'unit', label: w.unit, width: 90, align: 'right' as const },
    { key: 'amount', label: w.amount, width: 100, align: 'right' as const },
  ];
  const pad = 8;
  const head = () => {
    doc.rect(left, y, width, 24).fill(SOFT);
    let x = left;
    doc.font('B').fontSize(8.5).fillColor(MUTED);
    for (const c of cols) {
      doc.text(c.label, x + pad, y + 8, { width: c.width - pad * 2, align: c.align });
      x += c.width;
    }
    y += 24;
  };
  head();
  i.lines.forEach((l, n) => {
    const cells = [
      String(n + 1),
      l.productName,
      l.deliveredQuantity.toLocaleString('en-US'),
      won(l.unitPrice),
      won(l.lineValue),
    ];
    doc.font('R').fontSize(9.5);
    const h = Math.max(
      22,
      doc.heightOfString(l.productName, { width: cols[1]!.width - pad * 2 }) + 12,
    );
    if (y + h > bottom() - 10) {
      doc.addPage();
      y = doc.page.margins.top;
      head();
    }
    if (n % 2 === 1) doc.rect(left, y, width, h).fill('#fafbfc');
    let x = left;
    cells.forEach((text, k) => {
      const c = cols[k]!;
      doc
        .font(k === 4 ? 'B' : 'R')
        .fontSize(9.5)
        .fillColor(k === 0 ? MUTED : INK)
        .text(text, x + pad, y + 6, { width: c.width - pad * 2, align: c.align });
      x += c.width;
    });
    y += h;
    doc.moveTo(left, y).lineTo(right, y).lineWidth(0.5).strokeColor(LINE).stroke();
  });
  doc
    .font('R')
    .fontSize(8.5)
    .fillColor(MUTED)
    .text(
      fill(w.lines, {
        n: i.lines.length,
        p: pieces.toLocaleString('en-US'),
        items: i.lines.length === 1 ? 'item' : 'items',
        pieces: pieces === 1 ? 'piece' : 'pieces',
      }),
      left,
      y + 6,
      {
        width: width / 2,
      },
    );

  // ---- Totals, on the right, kept together.
  const boxW = 250;
  const boxX = right - boxW;
  if (y + 110 > bottom()) {
    doc.addPage();
    y = doc.page.margins.top;
  } else y += 12;
  const row = (label: string, value: string, bold = false, color = INK) => {
    doc
      .font(bold ? 'B' : 'R')
      .fontSize(bold ? 11 : 9.5)
      .fillColor(bold ? INK : MUTED);
    doc.text(label, boxX + 12, y, { width: boxW / 2 });
    doc
      .font('B')
      .fillColor(color)
      .text(value, boxX + boxW / 2, y, { width: boxW / 2 - 12, align: 'right' });
    y = doc.y + 6;
  };
  row(w.total, won(i.totalValue));
  if (i.paidValue !== null && i.remainingValue !== null) {
    row(w.paid, won(i.paidValue));
    doc.rect(boxX, y, boxW, 34).fill(SOFT);
    y += 10;
    row(w.due, won(Math.max(0, i.remainingValue)), true, i.remainingValue > 0 ? INK : GREEN);
  }
  y += 18;

  // ---- Notes.
  doc.font('R').fontSize(8.5).fillColor(MUTED);
  if (i.status === 'change_requested') {
    doc.fillColor(AMBER).text(w.correction, left, y, { width });
    y = doc.y + 4;
  }
  const note = i.status === 'ordered' ? w.estimateNote : fill(w.note, { name: i.supplier.name });
  doc.fillColor(MUTED).text(note, left, y, { width });

  // ---- Footer on every page.
  const range = doc.bufferedPageRange();
  for (let p = range.start; p < range.start + range.count; p++) {
    doc.switchToPage(p);
    // Writing below the bottom margin would otherwise start a new page.
    doc.page.margins.bottom = 0;
    const fy = doc.page.height - 34;
    doc
      .moveTo(left, fy - 8)
      .lineTo(right, fy - 8)
      .lineWidth(0.5)
      .strokeColor(LINE)
      .stroke();
    doc.font('R').fontSize(8).fillColor(MUTED);
    doc.text(`${i.number} · ${i.supplier.name}`, left, fy, { width: width / 2, lineBreak: false });
    doc.text(fill(w.page, { n: p + 1, t: range.count }), left + width / 2, fy, {
      width: width / 2,
      align: 'right',
      lineBreak: false,
    });
  }
  doc.end();
  return done;
}

function partyLines(p: InvoiceParty, w: Words): string[] {
  return [
    p.address ?? null,
    p.phone ? `${w.tel} ${p.phone}` : null,
    p.businessNumber ? `${w.bizNo} ${p.businessNumber}` : null,
  ].filter((s): s is string => !!s);
}
