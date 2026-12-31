import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-image', () => ({ Image: null }));
vi.mock('react-native', () => ({}));
for (const m of [
  './api',
  './awake',
  './feedback',
  './format',
  './i18n',
  './theme',
  './kit',
  './use-load',
])
  vi.doMock(m, () => ({}));
const { allMessages, seenId } = await import('./chat');

const m = (id: string, mine: boolean, createdAt: string) => ({
  id,
  mine,
  createdAt,
  body: id,
  senderName: null,
});

describe('a conversation', () => {
  const a = m('a', true, '2026-01-01T00:00:00Z');
  const b = m('b', false, '2026-01-02T00:00:00Z');
  const c = m('c', true, '2026-01-03T00:00:00Z');
  it('shows a message once when it is in both pages', () => {
    expect(allMessages([a, b], [b, c]).map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });
  it('marks only the last sent message as seen, once it was read', () => {
    expect(seenId([a, b, c], '2026-01-03T00:00:00Z')).toBe('c');
    expect(seenId([a, b, c], '2026-01-02T12:00:00Z')).toBeNull();
    expect(seenId([a, b, c])).toBeNull();
  });
});
