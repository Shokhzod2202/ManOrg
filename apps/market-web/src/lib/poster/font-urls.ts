import { withBase } from '../base-path';

/** Files in public/poster-fonts. The preview and the PDF both load these. */
export const POSTER_FONT_FILES = {
  jakarta600: '/poster-fonts/PlusJakartaSans-SemiBold.ttf',
  jakarta700: '/poster-fonts/PlusJakartaSans-Bold.ttf',
  jakarta800: '/poster-fonts/PlusJakartaSans-ExtraBold.ttf',
  kr700: '/poster-fonts/NotoSansKR-Bold.woff',
  kr800: '/poster-fonts/NotoSansKR-ExtraBold.woff',
  // Decided 2026-12-15 (owner): Russian on the poster.
  cy700: '/poster-fonts/NotoSans-Cyrillic-Bold.woff',
  cy800: '/poster-fonts/NotoSans-Cyrillic-ExtraBold.woff',
} as const;

export function posterFontFaceCss(): string {
  const j600 = withBase(POSTER_FONT_FILES.jakarta600);
  const j700 = withBase(POSTER_FONT_FILES.jakarta700);
  const j800 = withBase(POSTER_FONT_FILES.jakarta800);
  const kr700 = withBase(POSTER_FONT_FILES.kr700);
  const kr800 = withBase(POSTER_FONT_FILES.kr800);
  const cy700 = withBase(POSTER_FONT_FILES.cy700);
  const cy800 = withBase(POSTER_FONT_FILES.cy800);
  const cy = 'U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116';
  const kr = 'U+1100-11FF, U+3130-318F, U+AC00-D7A3, U+02BB, U+02BC, U+20A9';
  return `
@font-face { font-family: 'Poster Jakarta'; src: url('${j600}') format('truetype'); font-weight: 600; font-display: swap; }
@font-face { font-family: 'Poster Jakarta'; src: url('${j700}') format('truetype'); font-weight: 700; font-display: swap; }
@font-face { font-family: 'Poster Jakarta'; src: url('${j800}') format('truetype'); font-weight: 800; font-display: swap; }
@font-face { font-family: 'Poster KR'; src: url('${kr700}') format('woff'); font-weight: 600; font-display: swap; unicode-range: ${kr}; }
@font-face { font-family: 'Poster KR'; src: url('${kr700}') format('woff'); font-weight: 700; font-display: swap; unicode-range: ${kr}; }
@font-face { font-family: 'Poster KR'; src: url('${kr800}') format('woff'); font-weight: 800; font-display: swap; unicode-range: ${kr}; }
@font-face { font-family: 'Poster CY'; src: url('${cy700}') format('woff'); font-weight: 600; font-display: swap; unicode-range: ${cy}; }
@font-face { font-family: 'Poster CY'; src: url('${cy700}') format('woff'); font-weight: 700; font-display: swap; unicode-range: ${cy}; }
@font-face { font-family: 'Poster CY'; src: url('${cy800}') format('woff'); font-weight: 800; font-display: swap; unicode-range: ${cy}; }
`;
}
