/** The colours of one look. Each app gives its own; Haydar Systems has four. */
export interface Palette {
  ink: string;
  muted: string;
  paper: string;
  card: string;
  field: string;
  line: string;
  fieldLine: string;
  /** The main colour, for what a person should do next. */
  main: string;
  mainDeep: string;
  mainSoft: string;
  mainOff: string;
  /** Words on the main colour. */
  onMain: string;
  gold: string;
  goldSoft: string;
  goldInk: string;
  red: string;
  redSoft: string;
  ok: string;
  okSoft: string;
  greySoft: string;
  /** The tab bar, and the chosen tab in it. */
  bar: string;
  onBar: string;
  /** Always the same, on the camera and on colour. */
  white: string;
  black: string;
  dark: boolean;
  /** What else a look changes; left out, the shapes in `R` and the app's own font. */
  cardRadius?: number;
  btnRadius?: number;
  fieldRadius?: number;
  /** Cards without a line around them stand out by their colour only. */
  cardLine?: boolean;
  headingFont?: string;
}

/** The colours in use. Read while drawing, never at the top of a file: a look can change. */
export const C = {} as Palette;
let version = 0;
export function setColors(p: Palette): void {
  // What only the look before had (a heading font, a corner) must not stay.
  for (const k of Object.keys(C)) delete (C as Partial<Palette>)[k as keyof Palette];
  Object.assign(C, p);
  version += 1;
}

/** Styles that hold colours: made again when the look changes. */
export function themed<T>(make: () => T): () => T {
  let made: { v: number; value: T } | null = null;
  return () => {
    if (made?.v !== version) made = { v: version, value: make() };
    return made.value;
  };
}

export const R = { card: 22, field: 12, pill: 999 } as const;

/** Every control is at least this tall, so a thumb hits it. */
export const TOUCH = 48;

/** The tab bar: a 66 px pill, 10 px above the phone's own edge, as in every Haydar app. */
export const TAB = { body: 66, pad: 6, float: 10, radius: 26 } as const;

export const FONT = {
  500: 'PlusJakartaSans_500Medium',
  600: 'PlusJakartaSans_600SemiBold',
  700: 'PlusJakartaSans_700Bold',
  800: 'PlusJakartaSans_800ExtraBold',
} as const;
export type Weight = keyof typeof FONT;
