import { t, won } from '@manorg/app-native';
import {
  type Notice,
  producerNotice,
  producerNoticePage,
  storeNotice,
  storeNoticePage,
} from '../shared';
import { dayText } from './days';
import type { Membership } from './menu';

const REACTION: Record<string, string> = {
  thumbs_up: '👍',
  clap: '👏',
  heart: '❤️',
  fire: '🔥',
  thumbs_down: '👎',
};
const orgOf = (n: Notice, orgs: readonly Membership[]) =>
  orgs.find((m) => m.organization.id === n.organizationId);

/** The words of the website this notice's organization uses. */
export function noticeText(n: Notice, orgs: readonly Membership[]): string {
  const m = orgOf(n, orgs);
  return m?.organization.type === 'provider'
    ? producerNotice(n, { t, formatDate: dayText, emojiOf: (k) => REACTION[String(k)] ?? '' })
    : storeNotice(n, Boolean(m), { t, won, shortDate: dayText });
}

/** The page a notice is about, by its website address. */
export function noticePath(n: Notice, orgs: readonly Membership[]): string {
  const m = orgOf(n, orgs);
  if (!m) return '/app/notifications';
  if (m.organization.type === 'provider') return producerNoticePage(n);
  return storeNoticePage(n, false, m.organization.type === 'distributor', true);
}
