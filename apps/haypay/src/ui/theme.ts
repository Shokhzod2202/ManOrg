/** HayPay's one look: the logo's deep green and gold on quiet paper (the website's tokens). */
export const C = {
  ink: '#101828',
  muted: '#4d635b',
  paper: '#f3f6f4',
  card: '#ffffff',
  line: '#e1ebe5',
  green: '#006347',
  greenDeep: '#004f38',
  greenSoft: '#e5f3ec',
  greenDisabled: '#d5ebe2',
  gold: '#e89923',
  goldSoft: '#fbf3e3',
  goldInk: '#7a4f0d',
  red: '#b42318',
  redSoft: '#fde8e6',
  ok: '#1f5f27',
  okSoft: '#e6f4e8',
  greySoft: '#e7eeea',
  bar: '#101828',
  white: '#ffffff',
} as const;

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
