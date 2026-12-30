import { type Palette, setUpApp } from '@manorg/app-native';
import { API_ORIGIN } from './lib/config';
import { DICTS } from './lib/dictionaries';
import { mark } from './shared';

/** HayPay's one look: the logo's deep green and gold on quiet paper (the website's tokens). */
const GREEN: Palette = {
  ink: '#101828',
  muted: '#4d635b',
  paper: '#f3f6f4',
  card: '#ffffff',
  field: '#ffffff',
  line: '#e1ebe5',
  fieldLine: '#c9d8d0',
  main: '#006347',
  mainDeep: '#004f38',
  mainSoft: '#e5f3ec',
  mainOff: '#d5ebe2',
  onMain: '#ffffff',
  gold: '#e89923',
  goldSoft: '#fbf3e3',
  goldInk: '#7a4f0d',
  red: '#b42318',
  redSoft: '#fde8e6',
  ok: '#1f5f27',
  okSoft: '#e6f4e8',
  greySoft: '#e7eeea',
  bar: '#101828',
  onBar: '#ffffff',
  white: '#ffffff',
  black: '#101828',
  dark: false,
};

setUpApp({
  name: 'HayPay',
  id: 'haypay',
  origin: API_ORIGIN,
  push: 'haypay',
  channel: mark('Shopping'),
  dictionaries: DICTS,
  colors: GREEN,
});
