import { type Font as FkFont, type Path as FkPath } from '@pdf-lib/fontkit';
import {
  LineCapStyle,
  PDFDocument,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  type RGB,
} from 'pdf-lib';
import { withBase } from '../base-path';
import { type Locale } from '../i18n';
import { posterCopyFor } from './copy';
import { POSTER_FONT_FILES } from './font-urls';
import { ICONS, roundRectPath, type IconName } from './icons';
import {
  ACCENT,
  BLUE,
  BRAND_SIZE,
  BRAND_TOP,
  CARD_H,
  CARD_LEFT,
  CARD_R,
  CARD_TOP,
  CARD_W,
  CHIP_GAP,
  CHIP_H,
  CHIP_ICON,
  CHIP_TEXT,
  CHIPS_TOP,
  GOLD,
  HEAD_LEAD,
  HEAD_MAX,
  HEAD_TOP,
  HEAD_TRACK,
  HERO_CURVE,
  HERO_H,
  INK,
  KICKER_SIZE,
  KICKER_TOP,
  LOGO,
  PAGE_H,
  PAGE_W,
  PILL_H,
  QR_LEFT,
  QR_MM,
  QR_TOP,
  QUIET,
  SAFE,
  SAFE_W,
  STEP_NUM,
  STEP_SIZE,
  STEPS_TOP,
  TAG_SIZE,
  TAG_TOP,
  URL_H,
  mm,
} from './layout';
import { posterFileName, posterHost, posterQrText, qrMatrix, type PosterBonus } from './model';

/**
 * Decided 2026-12-12: the A3 poster is built in the browser with pdf-lib. Fonts are fetched
 * only when a poster is downloaded. Latin uses Plus Jakarta, subset to the glyphs drawn.
 * Hangul and the won sign are painted as vector outlines: pdf-lib's subset of this
 * Noto Sans KR file writes glyph data that readers cannot render.
 * The join link is drawn as vector modules, never as page text and never logged.
 */

export interface PosterFontBytes {
  jakarta600: Uint8Array;
  jakarta700: Uint8Array;
  jakarta800: Uint8Array;
  kr700: Uint8Array;
  kr800: Uint8Array;
  /** Decided 2026-12-15 (owner): Russian. Noto Sans Cyrillic, painted as outlines like Hangul. */
  cy700: Uint8Array;
  cy800: Uint8Array;
}

export interface PosterPdfInput {
  joinUrl: string;
  storeName: string;
  locale: Locale;
  bonus: PosterBonus | null;
  /** PNG or JPEG bytes. Anything else is ignored and the initial is drawn. */
  logo: Uint8Array | null;
}

const FONT_URLS: Record<keyof PosterFontBytes, string> = {
  jakarta600: withBase(POSTER_FONT_FILES.jakarta600),
  jakarta700: withBase(POSTER_FONT_FILES.jakarta700),
  jakarta800: withBase(POSTER_FONT_FILES.jakarta800),
  kr700: withBase(POSTER_FONT_FILES.kr700),
  kr800: withBase(POSTER_FONT_FILES.kr800),
  cy700: withBase(POSTER_FONT_FILES.cy700),
  cy800: withBase(POSTER_FONT_FILES.cy800),
};

/**
 * dist/fontkit.es.js (what the browser bundle loads) is `export default fontkit` only.
 * Vitest resolves the CJS build and exposes `create` on the module, so the old test passed.
 */
type FontkitApi = {
  create: (data: Uint8Array, postscriptName?: string) => FkFont;
};

function fontkitFrom(mod: FontkitApi & { default?: FontkitApi }): FontkitApi {
  const nested = mod.default;
  return nested && typeof nested.create === 'function' ? nested : mod;
}

type Weight = 600 | 700 | 800;

interface OutlineFace {
  unitsPerEm: number;
  has(cp: number): boolean;
  glyph(cp: number): { advanceWidth: number; path: FkPath };
}

interface Fonts {
  j600: PDFFont;
  j700: PDFFont;
  j800: PDFFont;
  k700: OutlineFace;
  k800: OutlineFace;
  c700: OutlineFace;
  c800: OutlineFace;
  jakartaHas: (font: PDFFont, cp: number) => boolean;
}

interface PathCommand {
  command: string;
  args: number[];
}

const paint = (hex: string): RGB => {
  const n = Number.parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

const C = {
  page: paint('#F2F7FF'),
  blue0: paint('#2AABEE'),
  blue1: paint('#2B7DEA'),
  blue2: paint(BLUE),
  ink: paint(INK),
  accent: paint(ACCENT),
  gold: paint(GOLD),
  white: rgb(1, 1, 1),
  line: paint('#DDE8FB'),
  shadow: paint('#0A288C'),
};

function mix(a: RGB, b: RGB, t: number): RGB {
  return rgb(
    a.red + (b.red - a.red) * t,
    a.green + (b.green - a.green) * t,
    a.blue + (b.blue - a.blue) * t,
  );
}

function heroAt(t: number): RGB {
  if (t < 0.45) return mix(C.blue0, C.blue1, t / 0.45);
  return mix(C.blue1, C.blue2, (t - 0.45) / 0.55);
}

function latinOf(fonts: Fonts, weight: Weight): PDFFont {
  if (weight === 800) return fonts.j800;
  if (weight === 700) return fonts.j700;
  return fonts.j600;
}

/** The outline face that has this character: Hangul and ₩ first, then Cyrillic. */
function outlineFor(fonts: Fonts, weight: Weight, cp: number): OutlineFace | null {
  const kr = weight === 800 ? fonts.k800 : fonts.k700;
  if (kr.has(cp)) return kr;
  const cy = weight === 800 ? fonts.c800 : fonts.c700;
  return cy.has(cp) ? cy : null;
}

/** Font y goes up; drawSvgPath flips y, so the path is stored with y negated. */
function outlineSvg(path: FkPath): string {
  const commands = (path as FkPath & { commands: PathCommand[] }).commands;
  let svg = '';
  for (const cmd of commands) {
    const a = cmd.args;
    if (cmd.command === 'moveTo' && a[0] != null && a[1] != null) svg += `M${a[0]} ${-a[1]}`;
    else if (cmd.command === 'lineTo' && a[0] != null && a[1] != null) svg += `L${a[0]} ${-a[1]}`;
    else if (
      cmd.command === 'quadraticCurveTo' &&
      a[0] != null &&
      a[1] != null &&
      a[2] != null &&
      a[3] != null
    )
      svg += `Q${a[0]} ${-a[1]} ${a[2]} ${-a[3]}`;
    else if (
      cmd.command === 'bezierCurveTo' &&
      a[0] != null &&
      a[1] != null &&
      a[2] != null &&
      a[3] != null &&
      a[4] != null &&
      a[5] != null
    )
      svg += `C${a[0]} ${-a[1]} ${a[2]} ${-a[3]} ${a[4]} ${-a[5]}`;
    else if (cmd.command === 'closePath') svg += 'Z';
  }
  return svg;
}

function advancePt(fonts: Fonts, weight: Weight, cp: number, sizePt: number): number {
  const latin = latinOf(fonts, weight);
  if (fonts.jakartaHas(latin, cp)) return latin.widthOfTextAtSize(String.fromCodePoint(cp), sizePt);
  const face = outlineFor(fonts, weight, cp);
  if (face) return (face.glyph(cp).advanceWidth / face.unitsPerEm) * sizePt;
  return sizePt * 0.3;
}

function measure(fonts: Fonts, text: string, sizeMm: number, weight: Weight, track = 0): number {
  const size = mm(sizeMm);
  let width = 0;
  const chars = [...text];
  chars.forEach((ch, i) => {
    width += advancePt(fonts, weight, ch.codePointAt(0) ?? 0, size);
    if (i < chars.length - 1) width += track * size;
  });
  return width;
}

function fitWidth(
  fonts: Fonts,
  lines: string[],
  maxWidthMm: number,
  maxSizeMm: number,
  weight: Weight,
  track = 0,
): number {
  let lo = 4;
  let hi = maxSizeMm;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    const widest = Math.max(...lines.map((line) => measure(fonts, line, mid, weight, track)));
    if (widest > mm(maxWidthMm)) hi = mid;
    else lo = mid;
  }
  return lo;
}

function drawLine(
  page: PDFPage,
  fonts: Fonts,
  text: string,
  xPt: number,
  baselinePt: number,
  sizeMm: number,
  weight: Weight,
  color: RGB,
  track = 0,
): void {
  const size = mm(sizeMm);
  let x = xPt;
  const latin = latinOf(fonts, weight);
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (fonts.jakartaHas(latin, cp)) {
      page.drawText(ch, { x, y: baselinePt, size, font: latin, color });
    } else {
      const face = outlineFor(fonts, weight, cp);
      const svg = face ? outlineSvg(face.glyph(cp).path) : '';
      if (face && svg)
        page.drawSvgPath(svg, { x, y: baselinePt, scale: size / face.unitsPerEm, color });
    }
    x += advancePt(fonts, weight, cp, size) + track * size;
  }
}

function capTopToBaseline(capTopMm: number, sizeMm: number): number {
  return mm(PAGE_H - capTopMm - sizeMm * 0.74);
}

function drawCentered(
  page: PDFPage,
  fonts: Fonts,
  text: string,
  centerMm: number,
  capTopMm: number,
  sizeMm: number,
  weight: Weight,
  color: RGB,
  track = 0,
): void {
  const width = measure(fonts, text, sizeMm, weight, track);
  drawLine(
    page,
    fonts,
    text,
    mm(centerMm) - width / 2,
    capTopToBaseline(capTopMm, sizeMm),
    sizeMm,
    weight,
    color,
    track,
  );
}

function drawRound(
  page: PDFPage,
  xMm: number,
  yMm: number,
  wMm: number,
  hMm: number,
  rMm: number,
  color: RGB,
  opacity = 1,
): void {
  page.drawSvgPath(roundRectPath(0, 0, wMm, hMm, Math.min(rMm, wMm / 2, hMm / 2)), {
    x: mm(xMm),
    y: mm(PAGE_H - yMm),
    scale: mm(1),
    color,
    opacity,
  });
}

function drawIcon(
  page: PDFPage,
  name: IconName,
  xMm: number,
  yMm: number,
  sizeMm: number,
  color: RGB,
): void {
  const icon = ICONS[name];
  page.drawSvgPath(icon.paths, {
    x: mm(xMm),
    y: mm(PAGE_H - yMm),
    scale: mm(sizeMm / 48),
    color: icon.filled ? color : undefined,
    borderColor: icon.filled ? undefined : color,
    borderWidth: icon.filled ? undefined : icon.stroke,
    borderLineCap: LineCapStyle.Round,
  });
}

function wrap(fonts: Fonts, text: string, sizeMm: number, maxMm: number, weight: Weight): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (current && measure(fonts, next, sizeMm, weight) > mm(maxMm)) {
      lines.push(current);
      current = word;
    } else current = next;
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

function fitWrapped(
  fonts: Fonts,
  text: string,
  maxWidthMm: number,
  maxSizeMm: number,
  weight: Weight,
  maxLines: number,
): { size: number; lines: string[] } {
  let size = maxSizeMm;
  let lines = wrap(fonts, text, size, maxWidthMm, weight);
  while (
    size > 4.5 &&
    (lines.length > maxLines ||
      lines.some((line) => measure(fonts, line, size, weight) > mm(maxWidthMm)))
  ) {
    size -= 0.25;
    lines = wrap(fonts, text, size, maxWidthMm, weight);
  }
  return { size, lines: lines.slice(0, maxLines) };
}

function drawHero(page: PDFPage): void {
  const band = 1.6;
  for (let y = 0; y < HERO_H; y += band) {
    page.drawRectangle({
      x: 0,
      y: mm(PAGE_H - y - band),
      width: mm(PAGE_W),
      height: mm(band + 0.05),
      color: heroAt(y / HERO_H),
    });
  }
  page.drawEllipse({
    x: mm(PAGE_W * 0.85),
    y: mm(PAGE_H - HERO_H * 0.08),
    xScale: mm(60),
    yScale: mm(45),
    color: C.white,
    opacity: 0.22,
  });
  page.drawEllipse({
    x: mm(20),
    y: mm(PAGE_H - HERO_H + 30),
    xScale: mm(75),
    yScale: mm(60),
    color: paint('#143CC8'),
    opacity: 0.28,
  });
  page.drawEllipse({
    x: mm(277),
    y: mm(PAGE_H - 45),
    xScale: mm(75),
    yScale: mm(75),
    borderColor: C.white,
    borderWidth: mm(2.2),
    borderOpacity: 0.13,
    color: C.white,
    opacity: 0,
  });
  page.drawEllipse({
    x: mm(12.5),
    y: mm(PAGE_H - 182.5),
    xScale: mm(47.5),
    yScale: mm(47.5),
    borderColor: C.white,
    borderWidth: mm(2.2),
    borderOpacity: 0.13,
    color: C.white,
    opacity: 0,
  });
  page.drawEllipse({
    x: mm(257),
    y: mm(PAGE_H - 120),
    xScale: mm(20),
    yScale: mm(20),
    color: C.white,
    opacity: 0.1,
  });
  const cy = HERO_H - HERO_CURVE;
  const rx = PAGE_W / 2;
  for (let y = cy; y <= HERO_H; y += 0.35) {
    const dy = (y + 0.17 - cy) / HERO_CURVE;
    const inside = Math.sqrt(Math.max(0, 1 - dy * dy)) * rx;
    const left = rx - inside;
    if (left > 0) {
      page.drawRectangle({
        x: 0,
        y: mm(PAGE_H - y - 0.4),
        width: mm(left),
        height: mm(0.42),
        color: C.page,
      });
    }
    const right = rx + inside;
    if (right < PAGE_W) {
      page.drawRectangle({
        x: mm(right),
        y: mm(PAGE_H - y - 0.4),
        width: mm(PAGE_W - right),
        height: mm(0.42),
        color: C.page,
      });
    }
  }
}

function drawQr(page: PDFPage, text: string): void {
  const { n, total, dark } = qrMatrix(text);
  const moduleMm = QR_MM / total;
  page.drawRectangle({
    x: mm(QR_LEFT),
    y: mm(PAGE_H - QR_TOP - QR_MM),
    width: mm(QR_MM),
    height: mm(QR_MM),
    color: C.white,
  });
  for (let row = 0; row < n; row++) {
    let col = 0;
    while (col < n) {
      while (col < n && !dark(col, row)) col++;
      const start = col;
      while (col < n && dark(col, row)) col++;
      if (col > start) {
        const x = QR_LEFT + (start + QUIET) * moduleMm;
        const yTop = QR_TOP + (row + QUIET) * moduleMm;
        page.drawRectangle({
          x: mm(x),
          y: mm(PAGE_H - yTop - moduleMm),
          width: mm((col - start) * moduleMm + 0.02),
          height: mm(moduleMm + 0.02),
          color: C.ink,
        });
      }
    }
  }
}

function drawBrand(
  page: PDFPage,
  fonts: Fonts,
  name: string,
  fresh: string,
  logo: PDFImage | null,
): void {
  drawRound(page, SAFE, BRAND_TOP, LOGO, LOGO, 4.5, C.white);
  if (logo) {
    const inset = 1.6;
    const size = LOGO - inset * 2;
    page.drawImage(logo, {
      x: mm(SAFE + inset),
      y: mm(PAGE_H - BRAND_TOP - inset - size),
      width: mm(size),
      height: mm(size),
    });
  } else {
    const initial = [...name.trim()][0]?.toLocaleUpperCase('en') ?? '?';
    const size = 9;
    const width = measure(fonts, initial, size, 800);
    drawLine(
      page,
      fonts,
      initial,
      mm(SAFE + LOGO / 2) - width / 2,
      mm(PAGE_H - BRAND_TOP - LOGO / 2) - mm(size) * 0.35,
      size,
      800,
      C.blue2,
    );
  }
  const pillPad = 7;
  const pillText = fitWidth(fonts, [fresh], 70, 9, 800, 0.04);
  const pillTextW = measure(fonts, fresh, pillText, 800, 0.04);
  const pillW = pillTextW / mm(1) + pillPad * 2;
  const pillX = SAFE + SAFE_W - pillW;
  drawRound(page, pillX, BRAND_TOP + (LOGO - PILL_H) / 2, pillW, PILL_H, PILL_H / 2, C.white);
  const star = fresh.startsWith('★') ? '★' : '';
  const rest = star ? fresh.slice(star.length) : fresh;
  let textX = mm(pillX + pillPad);
  const baseline = capTopToBaseline(
    BRAND_TOP + (LOGO - PILL_H) / 2 + (PILL_H - pillText * 0.74) / 2,
    pillText,
  );
  if (star) {
    drawLine(page, fonts, star, textX, baseline, pillText, 800, C.gold, 0.04);
    textX += measure(fonts, star, pillText, 800, 0.04);
  }
  drawLine(page, fonts, rest, textX, baseline, pillText, 800, C.blue2, 0.04);

  const nameMax = pillX - (SAFE + LOGO + 5) - 4;
  const nameSize = fitWidth(fonts, [name || ' '], Math.max(20, nameMax), BRAND_SIZE, 800, 0.01);
  drawLine(
    page,
    fonts,
    name,
    mm(SAFE + LOGO + 5),
    mm(PAGE_H - BRAND_TOP - LOGO / 2) - mm(nameSize) * 0.35,
    nameSize,
    800,
    C.white,
    0.01,
  );
}

async function embedLogo(doc: PDFDocument, logo: Uint8Array | null): Promise<PDFImage | null> {
  if (!logo || logo.length < 4) return null;
  try {
    if (logo[0] === 0x89 && logo[1] === 0x50) return await doc.embedPng(logo);
    if (logo[0] === 0xff && logo[1] === 0xd8) return await doc.embedJpg(logo);
  } catch {
    return null;
  }
  return null;
}

function drawChips(
  page: PDFPage,
  fonts: Fonts,
  lines: { icon: IconName; text: string; accent?: string }[],
): void {
  const colW = (SAFE_W - CHIP_GAP) / 2;
  lines.forEach((chip, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = SAFE + col * (colW + CHIP_GAP);
    const y = CHIPS_TOP + row * (CHIP_H + CHIP_GAP);
    drawRound(page, x, y + 0.8, colW, CHIP_H, 6, C.shadow, 0.08);
    drawRound(page, x, y, colW, CHIP_H, 6, C.white);
    page.drawSvgPath(roundRectPath(0, 0, colW, CHIP_H, 6), {
      x: mm(x),
      y: mm(PAGE_H - y),
      scale: mm(1),
      borderColor: C.line,
      borderWidth: mm(0.4),
    });
    const icon = CHIP_ICON;
    const iconY = y + (CHIP_H - icon) / 2;
    drawRound(page, x + 3.2, iconY, icon, icon, 4, C.accent);
    drawIcon(
      page,
      chip.icon,
      x + 3.2 + (icon - icon * 0.66) / 2,
      iconY + (icon - icon * 0.66) / 2,
      icon * 0.66,
      C.white,
    );
    const textX = x + 3.2 + icon + 3;
    const textW = colW - (textX - x) - 3;
    if (chip.accent) {
      const size = fitWidth(fonts, [`${chip.text} ${chip.accent}`], textW, CHIP_TEXT, 700);
      const cap = y + (CHIP_H - size * 0.74) / 2;
      drawLine(page, fonts, chip.text, mm(textX), capTopToBaseline(cap, size), size, 700, C.ink);
      const accentX = mm(textX) + measure(fonts, `${chip.text} `, size, 700);
      drawLine(page, fonts, chip.accent, accentX, capTopToBaseline(cap, size), size, 800, C.accent);
      return;
    }
    const fitted = fitWrapped(fonts, chip.text, textW, CHIP_TEXT, 700, 2);
    const block = fitted.lines.length * fitted.size * 1.05;
    fitted.lines.forEach((line, li) => {
      const cap = y + (CHIP_H - block) / 2 + li * fitted.size * 1.05;
      drawLine(
        page,
        fonts,
        line,
        mm(textX),
        capTopToBaseline(cap, fitted.size),
        fitted.size,
        700,
        C.ink,
      );
    });
  });
}

export async function buildPosterPdf(
  input: PosterPdfInput,
  bytes: PosterFontBytes,
): Promise<Uint8Array> {
  const mod = (await import('@pdf-lib/fontkit')) as unknown as FontkitApi & {
    default?: FontkitApi;
  };
  const fontkit = fontkitFrom(mod);
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(`${input.storeName} poster`);
  doc.setLanguage(input.locale);
  const page = doc.addPage([mm(PAGE_W), mm(PAGE_H)]);
  const embed = (data: Uint8Array) => doc.embedFont(data, { subset: true });
  const [j600, j700, j800] = await Promise.all([
    embed(bytes.jakarta600),
    embed(bytes.jakarta700),
    embed(bytes.jakarta800),
  ]);
  const sets = new Map<PDFFont, Set<number>>();
  for (const font of [j600, j700, j800]) sets.set(font, new Set(font.getCharacterSet()));
  const face = (data: Uint8Array): OutlineFace => {
    const font: FkFont = fontkit.create(data);
    return {
      unitsPerEm: font.unitsPerEm,
      has: (cp) => font.hasGlyphForCodePoint(cp),
      glyph: (cp) => font.glyphForCodePoint(cp),
    };
  };
  const fonts: Fonts = {
    j600,
    j700,
    j800,
    k700: face(bytes.kr700),
    k800: face(bytes.kr800),
    c700: face(bytes.cy700),
    c800: face(bytes.cy800),
    jakartaHas: (font, cp) => sets.get(font)?.has(cp) ?? false,
  };
  const copy = posterCopyFor(input.locale, input.bonus);
  const host = posterHost(input.joinUrl);

  const logo = await embedLogo(doc, input.logo);
  page.drawRectangle({ x: 0, y: 0, width: mm(PAGE_W), height: mm(PAGE_H), color: C.page });
  drawHero(page);
  drawBrand(page, fonts, input.storeName, copy.fresh, logo);

  const kickerSize = fitWidth(fonts, [copy.kicker], SAFE_W, KICKER_SIZE, 700, 0.06);
  drawCentered(page, fonts, copy.kicker, PAGE_W / 2, KICKER_TOP, kickerSize, 700, C.white, 0.06);

  const head = fitWidth(fonts, [copy.line1, copy.line2], SAFE_W, HEAD_MAX, 800, HEAD_TRACK);
  drawCentered(page, fonts, copy.line1, PAGE_W / 2, HEAD_TOP, head, 800, C.white, HEAD_TRACK);
  drawCentered(
    page,
    fonts,
    copy.line2,
    PAGE_W / 2,
    HEAD_TOP + head * HEAD_LEAD,
    head,
    800,
    C.gold,
    HEAD_TRACK,
  );
  const tag = fitWidth(fonts, [copy.tagline], SAFE_W, TAG_SIZE, 600);
  drawCentered(page, fonts, copy.tagline, PAGE_W / 2, TAG_TOP, tag, 600, C.white);

  drawRound(page, CARD_LEFT + 1.2, CARD_TOP + 2.2, CARD_W, CARD_H, CARD_R, C.shadow, 0.2);
  drawRound(page, CARD_LEFT, CARD_TOP, CARD_W, CARD_H, CARD_R, C.white);
  page.drawSvgPath(roundRectPath(0, 0, CARD_W, CARD_H, CARD_R), {
    x: mm(CARD_LEFT),
    y: mm(PAGE_H - CARD_TOP),
    scale: mm(1),
    borderColor: C.white,
    borderWidth: mm(0.7),
    borderOpacity: 0.85,
  });
  drawQr(page, posterQrText(input.joinUrl));

  const urlTop = CARD_TOP + CARD_H - URL_H;
  page.drawRectangle({
    x: mm(CARD_LEFT + CARD_R),
    y: mm(PAGE_H - urlTop),
    width: mm(CARD_W - CARD_R * 2),
    height: mm(0.45),
    color: paint('#E3ECFB'),
  });
  const urlSize = fitWidth(fonts, [host], CARD_W - 16, 12, 800);
  drawCentered(
    page,
    fonts,
    host,
    PAGE_W / 2,
    urlTop + (URL_H - urlSize * 0.74) / 2,
    urlSize,
    800,
    C.blue2,
  );

  const scanSize = fitWidth(fonts, [copy.scan], 80, 9, 800);
  const scanW = measure(fonts, copy.scan, scanSize, 800) / mm(1) + 9 + 8;
  const pillW = Math.max(scanW, 52);
  const pillX = (PAGE_W - pillW) / 2;
  const pillY = CARD_TOP - PILL_H / 2;
  drawRound(page, pillX, pillY, pillW, PILL_H, PILL_H / 2, C.ink);
  drawIcon(page, 'camera', pillX + 4, pillY + (PILL_H - 9) / 2, 9, C.white);
  drawLine(
    page,
    fonts,
    copy.scan,
    mm(pillX + 15),
    capTopToBaseline(pillY + (PILL_H - scanSize * 0.74) / 2, scanSize),
    scanSize,
    800,
    C.white,
  );

  const colW = (SAFE_W - 8) / 3;
  copy.steps.forEach((step, i) => {
    const x = SAFE + i * (colW + 4);
    const cy = STEPS_TOP + STEP_NUM / 2;
    page.drawEllipse({
      x: mm(x + STEP_NUM / 2),
      y: mm(PAGE_H - cy),
      xScale: mm(STEP_NUM / 2),
      yScale: mm(STEP_NUM / 2),
      color: C.accent,
    });
    const num = String(i + 1);
    const numSize = 8;
    const numW = measure(fonts, num, numSize, 800);
    drawLine(
      page,
      fonts,
      num,
      mm(x + STEP_NUM / 2) - numW / 2,
      mm(PAGE_H - cy) - mm(numSize) * 0.35,
      numSize,
      800,
      C.white,
    );
    const fitted = fitWrapped(fonts, step, colW - STEP_NUM - 3, STEP_SIZE, 800, 2);
    fitted.lines.forEach((line, li) => {
      const cap =
        STEPS_TOP + (STEP_NUM - fitted.lines.length * fitted.size) / 2 + li * fitted.size * 1.05;
      drawLine(
        page,
        fonts,
        line,
        mm(x + STEP_NUM + 3),
        capTopToBaseline(cap, fitted.size),
        fitted.size,
        800,
        C.ink,
      );
    });
  });

  const chips: { icon: IconName; text: string; accent?: string }[] = [
    { icon: 'scan', text: copy.scanChip },
  ];
  if (copy.bonusPay && copy.bonusGet)
    chips.push({ icon: 'gift', text: copy.bonusPay, accent: copy.bonusGet });
  chips.push({ icon: 'bank', text: copy.payChip }, { icon: 'send', text: copy.alertChip });
  drawChips(page, fonts, chips);

  return doc.save();
}

export async function loadPosterFontBytes(): Promise<PosterFontBytes> {
  const entries = await Promise.all(
    (Object.keys(FONT_URLS) as (keyof PosterFontBytes)[]).map(async (key) => {
      const res = await fetch(FONT_URLS[key]);
      if (!res.ok) throw new Error('poster fonts');
      return [key, new Uint8Array(await res.arrayBuffer())] as const;
    }),
  );
  const out = {} as PosterFontBytes;
  for (const [key, data] of entries) out[key] = data;
  return out;
}

/** Downloads an A3 PDF. The file name is the store name, never the join token. */
export async function downloadPosterPdf(input: PosterPdfInput): Promise<void> {
  const bytes = await buildPosterPdf(input, await loadPosterFontBytes());
  const blob = new Blob([Uint8Array.from(bytes)], { type: 'application/pdf' });
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = posterFileName(input.storeName);
  document.body.appendChild(a);
  a.click();
  a.remove();
  // iOS Safari cancels the download if the blob URL is revoked in the same turn.
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}
