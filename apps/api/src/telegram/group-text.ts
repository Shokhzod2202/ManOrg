import { translate } from '../common/i18n';
import { addDays } from '../common/time';
import { esc } from './telegram.text';

/**
 * Decided 2026-12-03: what the bot reads and writes in Telegram groups and topics. Pure functions,
 * so parsing and wording are tested without Telegram.
 */

// ------------------------------------------------------------------ commands

export interface GroupCommand {
  name: string;
  /** Everything after the command, lines kept. */
  body: string;
}

/**
 * `/order@MyBot …` in a group names the bot it is for; a command for another bot is not ours.
 * Plain text is not a command (with privacy mode on, Telegram sends the bot commands only).
 */
export function parseCommand(text: string, botUsername: string): GroupCommand | null {
  const m = /^\/([a-z_]+)(?:@(\w+))?(?:[ \t]+|(?=\n)|$)([\s\S]*)$/i.exec(text.trim());
  if (!m) return null;
  if (m[2] && m[2].toLowerCase() !== botUsername.toLowerCase()) return null;
  return { name: m[1]!.toLowerCase(), body: m[3]!.trim() };
}

// ------------------------------------------------------------------ orders

export interface WantedLine {
  text: string;
  quantity: number;
}

export interface ParsedOrder {
  /** A date the sender named, as YYYY-MM-DD; otherwise the next delivery day is used. */
  date: string | null;
  lines: WantedLine[];
  /** Lines that have no quantity. */
  unreadable: string[];
}

const TODAY = new Set(['today', 'bugun', '오늘']);
const TOMORROW = new Set(['tomorrow', 'ertaga', '내일']);

/**
 * "/order 2026-12-05\nBaguette 20\nCroissant x 10, 3 Muffin". Lines are split by new lines,
 * commas or semicolons; the quantity is the number at the end or at the start of a line.
 */
export function parseOrder(body: string, today: string): ParsedOrder {
  const parts = body
    .split(/[\n,;]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  let date: string | null = null;
  const first = parts[0]?.split(/\s+/) ?? [];
  const head = first[0]?.toLowerCase() ?? '';
  const named = readDate(head, today);
  if (named) {
    date = named;
    const rest = first.slice(1).join(' ');
    if (rest) parts[0] = rest;
    else parts.shift();
  }
  const lines: WantedLine[] = [];
  const unreadable: string[] = [];
  for (const part of parts) {
    const end = /^(.*?\S)\s*(?:[x×*:=-]\s*)?(\d{1,6})\s*(?:pcs|ta|개|dona)?\.?$/i.exec(part);
    const start = /^(\d{1,6})\s*(?:[x×*]\s*)?(?:pcs|ta|개|dona)?\s+(.*\S)$/i.exec(part);
    if (end && !/^\d+$/.test(end[1]!.trim())) {
      lines.push({ text: end[1]!.trim(), quantity: Number(end[2]) });
    } else if (start) {
      lines.push({ text: start[2]!.trim(), quantity: Number(start[1]) });
    } else {
      unreadable.push(part);
    }
  }
  return { date, lines, unreadable };
}

function readDate(token: string, today: string): string | null {
  if (TODAY.has(token)) return today;
  if (TOMORROW.has(token)) return addDays(today, 1);
  const full = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(token);
  const short = /^(\d{1,2})[-./](\d{1,2})$/.exec(token);
  let y: number, mo: number, d: number;
  if (full) [y, mo, d] = [Number(full[1]), Number(full[2]), Number(full[3])];
  else if (short) {
    // "12-05" or "12.05": month first, as dates are written in the app. A day already past this
    // year means next year.
    [mo, d] = [Number(short[1]), Number(short[2])];
    y = Number(today.slice(0, 4));
    if (`${y}-${pad(mo)}-${pad(d)}` < today) y += 1;
  } else return null;
  const iso = `${y}-${pad(mo)}-${pad(d)}`;
  const check = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(check.getTime()) && check.toISOString().slice(0, 10) === iso ? iso : null;
}

const pad = (n: number) => String(n).padStart(2, '0');
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

export interface CatalogItem {
  id: string;
  name: string;
}

export interface MatchResult {
  lines: { productId: string; name: string; quantity: number }[];
  unknown: string[];
  ambiguous: { text: string; options: string[] }[];
}

/**
 * The same name as a product (any case), else the one product whose name contains what was typed.
 * The same product twice adds up.
 */
export function matchProducts(wanted: WantedLine[], catalog: CatalogItem[]): MatchResult {
  const result: MatchResult = { lines: [], unknown: [], ambiguous: [] };
  const byId = new Map<string, { productId: string; name: string; quantity: number }>();
  for (const w of wanted) {
    const q = norm(w.text);
    let found = catalog.filter((p) => norm(p.name) === q);
    if (found.length === 0) found = catalog.filter((p) => norm(p.name).includes(q));
    if (found.length === 0) result.unknown.push(w.text);
    else if (found.length > 1)
      result.ambiguous.push({ text: w.text, options: found.slice(0, 5).map((p) => p.name) });
    else {
      const p = found[0]!;
      const line = byId.get(p.id) ?? { productId: p.id, name: p.name, quantity: 0 };
      line.quantity += w.quantity;
      byId.set(p.id, line);
    }
  }
  result.lines = [...byId.values()].filter((l) => l.quantity > 0);
  return result;
}

// ------------------------------------------------------------------ messages

export const t = (template: string, locale: string | null | undefined, vars = {}) =>
  translate(template, locale, vars);

export function groupHelp(botUsername: string, locale: string | null | undefined): string {
  return [
    t('<b>Haydar bot in this group</b>', locale),
    '',
    t('To order, send one product per line:', locale),
    '<code>/order\nBaguette 20\nCroissant 10</code>',
    t('Or just write your order here as usual: I read it and reply with Confirm.', locale),
    t('Add a date on the first line to order for another day: {example}', locale, {
      example: '<code>/order 2026-12-24</code>',
    }),
    '',
    t(
      'Only contractor admins who connected their Telegram in the app (Settings) can order.',
      locale,
    ),
    t('A bakery admin connects this group in Haydar: Settings → Telegram groups.', locale),
  ].join('\n');
}

export function orderPreview(
  input: {
    date: string;
    bakery: string;
    contractor: string;
    sender: string;
    lines: { name: string; quantity: number }[];
    /** Read from a free-text message: products it could not find, and instructions. */
    notFound?: string[];
    note?: string | null;
  },
  locale: string | null | undefined,
): string {
  return [
    `🧾 ${t('<b>Order for {date}</b>', locale, { date: esc(input.date) })}`,
    `${esc(input.contractor)} → ${esc(input.bakery)}`,
    '',
    ...input.lines.map((l) => `• ${esc(l.name)} × <b>${l.quantity}</b>`),
    ...(input.notFound?.length
      ? [
          '',
          `⚠️ ${t('Not in the product list, not ordered: {names}', locale, {
            names: esc(input.notFound.join(', ')),
          })}`,
        ]
      : []),
    ...(input.note ? ['', `📝 ${esc(input.note)}`] : []),
    '',
    t('{name}, press Confirm to send this order.', locale, { name: esc(input.sender) }),
  ].join('\n');
}

export interface PostDelivery {
  contractor: { name: string };
  deliveryDate: string;
  lines: {
    productId: string;
    productName: string;
    orderedQuantity: number;
    deliveredQuantity: number;
    difference: number;
    isUnordered: boolean;
  }[];
  pendingChange: {
    lines: { productId: string; deliveredQuantity: number; productName?: string }[];
    requestedBy: string;
    reason: string | null;
  } | null;
}

export type DeliveryEvent =
  | 'delivery.completed'
  | 'delivery.confirmed'
  | 'delivery.change_requested'
  | 'delivery.change_approved'
  | 'delivery.change_rejected';

const HEADINGS: Record<DeliveryEvent, string> = {
  'delivery.completed': '🚚 <b>Delivery completed</b>',
  'delivery.confirmed': '☑️ <b>Delivery confirmed by the contractor</b>',
  'delivery.change_requested': '✏️ <b>Delivery correction asked</b>',
  'delivery.change_approved': '✅ <b>Delivery correction approved</b>',
  'delivery.change_rejected': '↩️ <b>Delivery correction rejected</b>',
};

/** One post for a group: what happened, to whose delivery, and the numbers. */
export function deliveryPost(
  event: DeliveryEvent,
  d: PostDelivery,
  locale: string | null | undefined,
): string {
  const out = [t(HEADINGS[event], locale), `<b>${esc(d.contractor.name)}</b> · ${d.deliveryDate}`];
  if (event === 'delivery.change_requested' && d.pendingChange) {
    out.push(
      t(
        d.pendingChange.requestedBy === 'provider'
          ? 'Asked by the bakery'
          : 'Asked by the contractor',
        locale,
      ),
      '',
    );
    const current = new Map(d.lines.map((l) => [l.productId, l]));
    for (const l of d.pendingChange.lines) {
      const now = current.get(l.productId);
      const name = now?.productName ?? l.productName ?? '?';
      out.push(`• ${esc(name)}: ${now?.deliveredQuantity ?? 0} → <b>${l.deliveredQuantity}</b>`);
    }
    if (d.pendingChange.reason)
      out.push('', `${t('Reason', locale)}: ${esc(d.pendingChange.reason)}`);
  } else if (event === 'delivery.change_rejected') {
    out.push(t('The delivery stays as it was.', locale));
  } else {
    out.push('');
    for (const l of d.lines) {
      if (l.isUnordered) {
        out.push(
          `• ${esc(l.productName)}: <b>${l.deliveredQuantity}</b> (${t('not ordered', locale)})`,
        );
      } else if (l.difference === 0) {
        out.push(`• ${esc(l.productName)}: <b>${l.deliveredQuantity}</b>`);
      } else {
        const sign = l.difference > 0 ? '+' : '−';
        out.push(
          `• ${esc(l.productName)}: <b>${l.deliveredQuantity}</b> ${t(
            'of {ordered} ordered',
            locale,
            {
              ordered: String(l.orderedQuantity),
            },
          )} (${sign}${Math.abs(l.difference)})`,
        );
      }
    }
    const ordered = d.lines.reduce((s, l) => s + l.orderedQuantity, 0);
    const delivered = d.lines.reduce((s, l) => s + l.deliveredQuantity, 0);
    out.push(
      '',
      t('Total: {delivered} delivered, {ordered} ordered', locale, {
        delivered: String(delivered),
        ordered: String(ordered),
      }),
    );
  }
  const text = out.join('\n');
  return text.length > 4000 ? `${text.slice(0, 3990)}…` : text;
}
