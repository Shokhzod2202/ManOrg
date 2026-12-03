import { z } from 'zod';
import { type LlmProvider } from '../bot/llm/types';
import { type CatalogItem, matchProducts, parseOrder } from './group-text';

/**
 * Decided 2026-12-03: a contractor's ordinary message in its Telegram group, read as an order
 * without /order. The AI model turns free text in any language into catalogue products and
 * quantities; without a model, or when it fails, a plain line reader is used. Nothing is ordered
 * here: the result is shown back with Confirm (CLAUDE.md rule 7, spec section 10).
 */
export interface ReadOrder {
  /** False for greetings, questions and other chat: the bot stays quiet. */
  isOrder: boolean;
  date: string | null;
  lines: { productId: string; name: string; quantity: number }[];
  /** What looked like an ordered product but is not in the catalogue. */
  notFound: string[];
  /** Instructions for the bakery written with the order, in the sender's words. */
  note: string | null;
  by: 'ai' | 'rules';
}

const TOOL = 'record_order';

const answer = z.object({
  is_order: z.boolean(),
  delivery_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  lines: z
    .array(
      z.object({
        product: z.number().int(),
        quantity: z.number().int(),
        written: z.string().max(200),
      }),
    )
    .max(200),
  not_found: z.array(z.string().max(200)).max(50),
  note: z.string().max(1000).nullable(),
});

const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' });

function system(catalog: CatalogItem[], today: string, defaultDate: string): string {
  return [
    'You read messages that a contractor (a shop or cafe) writes in a Telegram group to the bakery that supplies it, and record the orders in them by calling record_order exactly once.',
    'Messages are in Uzbek (Latin or Cyrillic), Russian, Korean or English, often informal, with greetings and chat around the list.',
    '',
    'Rules:',
    '- is_order is true only when the message asks the bakery for products. Greetings, questions, thanks, delivery chat and complaints are not orders: is_order false, no lines.',
    '- Use only products from the catalogue below; give each line the catalogue number of the product meant. Spelling, transliteration, Cyrillic and abbreviations vary: match by meaning ("Go‘shtli non" = "Goshtli non", "somsa" = "samsa").',
    '- A size or weight that is part of a product name is not the quantity: "Non 1kg - 50" is 50 of "Non 1kg", and "Non 900g-50" is 50 of "Non 900g" (a different product).',
    '- When a line gives packs or boxes with a count each, multiply: "3 ta (12 talik)" or "3 boxes of 12" is 36; "2bx (27kg dan)" is 54 when the product is counted in kg.',
    '- Lines with 0, "yo‘q", "kerak emas" or "-" are not ordered: leave them out.',
    '- The same product twice adds up into one line.',
    '- A line that is clearly an ordered product but matches nothing in the catalogue goes to not_found, as written.',
    `- Dates: today is ${today} (${WEEKDAY.format(new Date(`${today}T00:00:00Z`))}). Set delivery_date only when the message names a day ("ertaga" / "завтра" / "내일" = tomorrow, "indinga" = the day after, a weekday = its next date, a written date). Otherwise null; the usual day is ${defaultDate}.`,
    '- note: any instruction for the bakery written with the order (a delivery time, "cut in half", "less salt", "same as yesterday plus…"), in the sender’s words. Null when there is none. Greetings are not notes.',
    '',
    'Catalogue (number: name):',
    ...catalog.map((p, i) => `${i + 1}: ${p.name}`),
  ].join('\n');
}

const toolSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['is_order', 'delivery_date', 'lines', 'not_found', 'note'],
  properties: {
    is_order: { type: 'boolean' },
    delivery_date: {
      type: ['string', 'null'],
      description: 'YYYY-MM-DD, only when the message names a day.',
    },
    lines: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['product', 'quantity', 'written'],
        properties: {
          product: { type: 'integer', description: 'The catalogue number.' },
          quantity: { type: 'integer', description: 'The total ordered, after multiplying.' },
          written: { type: 'string', description: 'The line as the sender wrote it.' },
        },
      },
    },
    not_found: { type: 'array', items: { type: 'string' } },
    note: { type: ['string', 'null'] },
  },
};

export async function readOrderWithAi(
  llm: LlmProvider,
  text: string,
  catalog: CatalogItem[],
  today: string,
  defaultDate: string,
): Promise<ReadOrder | null> {
  const turn = await llm.complete({
    system: system(catalog, today, defaultDate),
    tools: [
      {
        name: TOOL,
        description: 'Record what the message orders (or that it orders nothing).',
        inputSchema: toolSchema,
      },
    ],
    messages: [{ role: 'user', content: [{ type: 'text', text: text.slice(0, 4000) }] }],
  });
  const call = turn.content.find((b) => b.type === 'tool_use' && b.name === TOOL);
  if (!call || call.type !== 'tool_use') return null;
  const parsed = answer.safeParse(call.input);
  if (!parsed.success) return null;
  const a = parsed.data;
  const byId = new Map<string, { productId: string; name: string; quantity: number }>();
  for (const l of a.lines) {
    const p = catalog[l.product - 1];
    if (!p || l.quantity <= 0) continue;
    const line = byId.get(p.id) ?? { productId: p.id, name: p.name, quantity: 0 };
    line.quantity = Math.min(line.quantity + l.quantity, 100_000);
    byId.set(p.id, line);
  }
  return {
    isOrder: a.is_order,
    date: a.delivery_date && a.delivery_date >= today ? a.delivery_date : null,
    lines: [...byId.values()],
    notFound: a.not_found,
    note: a.note?.trim() || null,
    by: 'ai',
  };
}

/**
 * Without the model: "name number" lines only. A message counts as an order when at least one
 * line is a catalogue product; lines without a number (greetings) are skipped.
 */
export function readOrderByRules(text: string, catalog: CatalogItem[], today: string): ReadOrder {
  const parsed = parseOrder(text, today);
  const wanted = parsed.lines.filter((l) => l.quantity > 0);
  const matched = matchProducts(wanted, catalog);
  return {
    isOrder: matched.lines.length > 0,
    date: parsed.date,
    lines: matched.lines,
    notFound: [...matched.unknown, ...matched.ambiguous.map((x) => x.text)],
    note: null,
    by: 'rules',
  };
}
