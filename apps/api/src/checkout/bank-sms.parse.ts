/**
 * Decided 2026-12-11: deposit SMS and push texts from Korean banks. Each bank has its own
 * parser; a message that parser does not recognise falls through to the generic one. A withdrawal
 * (출금, with no incoming deposit) is not a payment and parses as nothing.
 */

export const BANKS = [
  'kb',
  'shinhan',
  'woori',
  'hana',
  'nh',
  'ibk',
  'kakaobank',
  'toss',
  'other',
] as const;
export type Bank = (typeof BANKS)[number];

export interface ParsedDeposit {
  amount: number;
  depositor: string;
}

const AMOUNT = String.raw`([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)`;
const NOT_A_NAME =
  /입금|출금|잔액|잔고|은행|발신|전자금융|카카오|토스|국민|신한|우리|하나|농협|기업/;

export function isBank(value: string): value is Bank {
  return (BANKS as readonly string[]).includes(value);
}

/** Zero-width characters a bank app sometimes inserts into a name. */
function stripInvisible(name: string): string {
  return name
    .replaceAll('\u200b', '')
    .replaceAll('\u200c', '')
    .replaceAll('\u200d', '')
    .replaceAll('\ufeff', '');
}

/**
 * Compared for a match: uppercase, with spaces and punctuation removed. A trailing 님 is the
 * bank's honorific, not part of the name. "Shokhzod Khaydarov" becomes "SHOKHZODKHAYDAROV".
 */
export function normalizeDepositor(name: string): string {
  return stripInvisible(name.normalize('NFKC'))
    .replace(/님$/u, '')
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/** exact: the same letters. truncated: the SMS is a cut-off prefix. partial: some of the client's words are covered. */
export type NameKind = 'exact' | 'truncated' | 'partial';

/** A bank often keeps only the start of a name. Three characters is the shortest cut we trust. */
const MIN_TRUNCATION = 3;
/** A one-letter word is an initial, not a name token. */
const MIN_WORD = 2;

/**
 * How much of the name the shopper typed the SMS covers.
 * Decided 2026-12-11: character coverage of the client's words (spaces, case and punctuation
 * already removed). A bank truncation — the SMS is a prefix of at least 3 characters — counts
 * the word it cuts through in full, so "SHOKHZODKHAYDA" covers "Shokhzod Khaydarov" completely.
 * Otherwise a client word counts in full when the SMS contains it, or an SMS word of at least 3
 * characters is a prefix of it. "KHAYDAROV" against "Shokhzod Khaydarov" is 9 of 17 characters.
 * Pass or fail uses covered * 100 >= threshold * total, not the rounded percent.
 */
export interface NameScore {
  covered: number;
  total: number;
  kind: NameKind | null;
  /** Rounded percent, stored on an approval. The threshold test does not use this rounding. */
  percent: number;
}

/** Words of the name the shopper typed, uppercased, spaces and punctuation removed. */
export function depositorWords(name: string): string[] {
  const cleaned = stripInvisible(name.normalize('NFKC'))
    .replace(/님$/u, '')
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  if (!cleaned) return [];
  return cleaned.split(/\s+/).filter((word) => word.length >= MIN_WORD);
}

export function scorePercent(covered: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((covered * 100) / total);
}

/** True when the covered characters meet the level's percent. Integer maths, inclusive. */
export function scorePasses(covered: number, total: number, threshold: number): boolean {
  if (total <= 0 || covered <= 0) return false;
  return covered * 100 >= threshold * total;
}

/** Shortest word a typo is allowed in (decided 2026-12-24). */
const MIN_TYPO_WORD = 6;

/** True when a and b differ by at most one letter added, removed or changed. */
export function oneEditApart(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) return false;
    if (a.length > b.length) i += 1;
    else if (b.length > a.length) j += 1;
    else {
      i += 1;
      j += 1;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** `sms` is the start of `word` with at most one typo (the bank cut the rest off). */
function fuzzyPrefix(word: string, sms: string): boolean {
  if (sms.length < MIN_TYPO_WORD) return false;
  return [sms.length - 1, sms.length, sms.length + 1].some(
    (n) => n >= MIN_TYPO_WORD && n <= word.length && oneEditApart(word.slice(0, n), sms),
  );
}

export function nameSimilarity(
  smsName: string,
  clientName: string,
  options: { typos?: boolean } = {},
): NameScore {
  const tokens = depositorWords(clientName);
  const total = tokens.reduce((n, word) => n + word.length, 0);
  const sms = normalizeDepositor(smsName);
  const client = normalizeDepositor(clientName);
  const empty: NameScore = { covered: 0, total, kind: null, percent: 0 };
  if (!sms || !client || total === 0) return empty;
  if (sms === client) return { covered: total, total, kind: 'exact', percent: 100 };
  const cut =
    tokens.join('') === client &&
    sms.length >= MIN_TRUNCATION &&
    sms.length < client.length &&
    (client.startsWith(sms) || (!!options.typos && fuzzyPrefix(client, sms)));
  if (cut) {
    let consumed = 0;
    let covered = 0;
    for (const token of tokens) {
      if (consumed >= sms.length) break;
      if (consumed + token.length <= sms.length) {
        covered += token.length;
        consumed += token.length;
      } else {
        const overlap = sms.length - consumed;
        if (overlap >= MIN_TRUNCATION) covered += token.length;
        consumed = sms.length;
      }
    }
    return { covered, total, kind: 'truncated', percent: scorePercent(covered, total) };
  }
  const smsTokens = depositorWords(smsName);
  let covered = 0;
  for (const token of tokens) {
    const hit =
      sms.includes(token) ||
      smsTokens.some((part) => part.length >= MIN_TRUNCATION && token.startsWith(part)) ||
      (!!options.typos &&
        token.length >= MIN_TYPO_WORD &&
        smsTokens.some(
          (part) =>
            part.length >= MIN_TYPO_WORD && (oneEditApart(token, part) || fuzzyPrefix(token, part)),
        ));
    if (hit) covered += token.length;
  }
  if (covered === 0) return empty;
  return { covered, total, kind: 'partial', percent: scorePercent(covered, total) };
}

/** The relation, or null when none of the client's name is covered. */
export function classifyName(smsName: string, clientName: string): NameKind | null {
  return nameSimilarity(smsName, clientName).kind;
}

function cleanName(raw: string): string {
  return stripInvisible(raw.normalize('NFKC')).replace(/님$/, '').replace(/\s+/g, ' ').trim();
}

function looksLikeName(raw: string): boolean {
  const name = cleanName(raw);
  if (name.length < 2 || name.length > 40) return false;
  if (NOT_A_NAME.test(name)) return false;
  if (/[0-9*]{3,}/.test(name)) return false;
  if (/^\d/.test(name)) return false;
  const compact = name.replace(/\s/g, '');
  return /^[가-힣]{2,10}$/.test(compact) || /^[A-Za-z][A-Za-z .'-]{1,39}$/.test(name);
}

function won(raw: string): number | null {
  const n = Number(raw.replace(/,/g, ''));
  if (!Number.isSafeInteger(n) || n <= 0 || n > 100_000_000) return null;
  return n;
}

/** The incoming amount. A withdrawal alone is not a deposit. */
function depositAmount(text: string): number | null {
  const incoming = /입금/.test(text) || /님(?:이|의)?[\s\S]{0,40}(?:보냈|보내)/.test(text);
  if (!incoming) return null;
  const match =
    text.match(new RegExp(String.raw`입금\s*${AMOUNT}\s*원?`)) ??
    text.match(new RegExp(String.raw`${AMOUNT}\s*원(?:을)?\s*(?:보냈|보내)`)) ??
    text.match(new RegExp(String.raw`님(?:이|의)?\s*${AMOUNT}\s*원`));
  return match?.[1] ? won(match[1]) : null;
}

function nameOnLine(line: string): string | null {
  const left = (line.split(/입금/)[0] ?? '').trim();
  const leftTokens = left.split(/\s+/).filter(Boolean);
  for (let i = leftTokens.length - 1; i >= 0; i -= 1) {
    const token = leftTokens[i];
    if (token && looksLikeName(token)) return cleanName(token);
  }
  const right = line.split(/원/).slice(1).join('원');
  for (const token of right.split(/\s+/).filter(Boolean)) {
    if (looksLikeName(token)) return cleanName(token);
  }
  return null;
}

function depositorName(text: string): string | null {
  const nim = text.match(/([가-힣A-Za-z][가-힣A-Za-z0-9 .'-]{0,30}?)님/);
  if (nim?.[1] && looksLikeName(nim[1])) return cleanName(nim[1]);
  const labeled = text.match(/(?:입금자|보낸\s*(?:사람|분))\s*[:：]?\s*([^\n]{2,40})/);
  if (labeled?.[1]) {
    const whole = labeled[1]
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/[.。].*$/, '');
    if (looksLikeName(whole)) return cleanName(whole);
  }
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const idx = lines.findIndex((l) => /입금|보냈|보내/.test(l));
  if (idx >= 0) {
    const onLine = nameOnLine(lines[idx] ?? '');
    if (onLine) return onLine;
    for (const line of [lines[idx - 1], lines[idx - 2], lines[idx + 1], lines[idx + 2]]) {
      if (!line || /전자금융/.test(line)) continue;
      if (looksLikeName(line)) return cleanName(line);
    }
  }
  return nameFromMixedLine(text);
}

/**
 * A name token on a line that also has the date, the account or the balance.
 * "KHAYDAROV 잔액" and "KHAYDAROV잔액1,225,460원" both yield KHAYDAROV.
 */
function nameToken(raw: string): string | null {
  const stripped = raw.replace(/(?:잔액|잔고).*$/u, '');
  const token = stripped.replace(/^[^가-힣A-Za-z]+/u, '').replace(/[^가-힣A-Za-z]+$/u, '');
  if (!token || !looksLikeName(token)) return null;
  return cleanName(token);
}

function nameFromMixedLine(text: string): string | null {
  const parts = text.split(/\s+/).filter(Boolean);
  const tokens: string[] = [];
  for (const part of parts) {
    const token = nameToken(part);
    if (token && !tokens.includes(token)) tokens.push(token);
  }
  if (tokens.length === 0) return null;
  if (tokens.length === 1) return tokens[0] ?? null;
  for (let i = 1; i < parts.length; i += 1) {
    if (/(?:잔액|잔고)/u.test(parts[i] ?? '')) {
      const prev = nameToken(parts[i - 1] ?? '');
      if (prev) return prev;
    }
  }
  return tokens[0] ?? null;
}

/** Any Korean deposit text: amount next to 입금 (or "님이 … 원을 보냈") and a depositor name. */
export function parseGeneric(text: string): ParsedDeposit | null {
  const amount = depositAmount(text);
  const depositor = depositorName(text);
  if (amount === null || !depositor) return null;
  return { amount, depositor };
}

function whenMarked(marker: RegExp, text: string): ParsedDeposit | null {
  if (!marker.test(text)) return null;
  return parseGeneric(text);
}

/** KB Kookmin: [KB] … name … 입금 amount, sometimes with 전자금융입금 between them. */
export function parseKb(text: string): ParsedDeposit | null {
  return whenMarked(/\[KB\]|KB국민|국민은행/, text);
}

/** Shinhan: 신한 … 입금 amount, name on the next line or the same one. */
export function parseShinhan(text: string): ParsedDeposit | null {
  return whenMarked(/신한은행|\[신한\]|(?:^|\s)신한(?:\s|\])/, text);
}

/** Woori. */
export function parseWoori(text: string): ParsedDeposit | null {
  return whenMarked(/우리은행|\[우리\]/, text);
}

/** Hana: the name often sits on the line above 입금. */
export function parseHana(text: string): ParsedDeposit | null {
  return whenMarked(/하나은행|\[하나\]/, text);
}

/** NH Nonghyup. Plain "농협" is the marker the bank's own SMS uses. */
export function parseNh(text: string): ParsedDeposit | null {
  return whenMarked(/NH농협|농협은행|\[NH\]|\[농협\]|농협/, text);
}

/** IBK. */
export function parseIbk(text: string): ParsedDeposit | null {
  return whenMarked(/IBK|기업은행/, text);
}

/**
 * KakaoBank push: "홍길동님이 50,000원을 보냈습니다." Incoming, so someone else 보냈 it.
 * An outgoing "출금" with no 입금 and no 님이 is ignored by the shared rules.
 */
export function parseKakao(text: string): ParsedDeposit | null {
  return whenMarked(/카카오뱅크|kakaobank/i, text);
}

/** Toss Bank push: "홍길동님이 50,000원을 보냈어요." or "보낸 분". */
export function parseToss(text: string): ParsedDeposit | null {
  return whenMarked(/토스뱅크|\[토스\]/, text);
}

const PARSERS: Record<Exclude<Bank, 'other'>, (text: string) => ParsedDeposit | null> = {
  kb: parseKb,
  shinhan: parseShinhan,
  woori: parseWoori,
  hana: parseHana,
  nh: parseNh,
  ibk: parseIbk,
  kakaobank: parseKakao,
  toss: parseToss,
};

/**
 * The store's bank first, then the generic deposit parser. `other` is generic only.
 * Null when this is not a deposit we can read (no amount, no name, or a withdrawal).
 */
export function parseBankMessage(bank: Bank, text: string): ParsedDeposit | null {
  if (bank !== 'other') {
    const specific = PARSERS[bank](text);
    if (specific) return specific;
  }
  return parseGeneric(text);
}

/** Guess a bank from the account name the store already typed, for the settings default. */
export function suggestBank(bankName: string): Bank | null {
  const folded = bankName.normalize('NFKC').toLowerCase();
  if (/국민|kookmin/.test(bankName) || /\bkb\b/.test(folded)) return 'kb';
  if (bankName.includes('신한') || folded.includes('shinhan')) return 'shinhan';
  if (bankName.includes('우리') || folded.includes('woori')) return 'woori';
  if (bankName.includes('하나') || folded.includes('hana')) return 'hana';
  if (bankName.includes('농협') || folded.includes('nonghyup') || /\bnh\b/.test(folded))
    return 'nh';
  if (bankName.includes('기업') || folded.includes('ibk')) return 'ibk';
  if (bankName.includes('카카오') || folded.includes('kakao')) return 'kakaobank';
  if (bankName.includes('토스') || folded.includes('toss')) return 'toss';
  return null;
}
