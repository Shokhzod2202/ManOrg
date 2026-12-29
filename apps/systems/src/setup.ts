import { setUpApp } from '@manorg/app-native';
import { API_ORIGIN } from './lib/config';
import { DICTS } from './lib/dictionaries';
import { LOOKS } from './lib/looks';
import { orgId } from './lib/org';
import { mark } from './shared';

setUpApp({
  name: 'HAYDAR SYSTEMS',
  id: 'systems',
  origin: API_ORIGIN,
  push: 'systems',
  channel: mark('Work'),
  dictionaries: DICTS,
  colors: LOOKS[0]!.colors,
  organization: orgId,
});
