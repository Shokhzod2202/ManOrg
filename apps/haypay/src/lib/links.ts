/**
 * Where a link or a tapped message opens in the app. Store posters, join links and messages carry
 * the website's address; the app opens the same place. Anything it does not know opens the start.
 */
const ID = '[0-9a-fA-F-]{36}';

export function screenFor(url: string): string {
  let path: string;
  let query: URLSearchParams;
  try {
    // haypay://join/a/b has "join" as its host; an https link has the whole path after the host.
    const own = /^haypay:\/\/\/?/i.test(url);
    const u = new URL(own ? url.replace(/^haypay:\/\/\/?/i, 'https://x/') : url, 'https://x');
    path = u.pathname.replace(/^\/client(?=\/|$)/, '').replace(/\/+$/, '');
    query = u.searchParams;
  } catch {
    return '/';
  }
  const join = new RegExp(`^/join/(${ID})/([A-Za-z0-9_-]+)$`).exec(path);
  if (join) return `/join/${join[1]}/${join[2]}${query.get('src') === 'qr' ? '?src=qr' : ''}`;
  const p = path.replace(/^\/app(?=\/|$)/, '');
  const purchase = new RegExp(`^/purchases?/(${ID})$`).exec(p);
  if (purchase) return `/purchase/${purchase[1]}`;
  const store = new RegExp(`^/stores?/(${ID})(/chat)?$`).exec(p);
  if (store) return `/store/${store[1]}${store[2] ?? ''}`;
  const shop = query.get('store');
  const chosen = shop && new RegExp(`^${ID}$`).test(shop) ? `?store=${shop}` : '';
  if (p === '/coupons' || p === '/basket') return `${p}${chosen}`;
  if (['/stores', '/scan', '/purchases', '/settings', '/chats'].includes(p)) return p;
  if (['/signin', '/signup', '/forgot'].includes(p)) return p;
  return '/';
}

/** A tapped message from the server (its `data`). */
export function screenForMessage(data: Record<string, unknown> | null | undefined): string {
  const id = (v: unknown) => (typeof v === 'string' && new RegExp(`^${ID}$`).test(v) ? v : null);
  const type = typeof data?.type === 'string' ? data.type : '';
  const store = id(data?.organizationId);
  const purchase = id(data?.purchaseId);
  if (type === 'client.chat_message') return store ? `/store/${store}/chat` : '/chats';
  if (type.startsWith('client.coupon')) return '/coupons';
  if (purchase) return `/purchase/${purchase}`;
  if (type === 'client.points_added' && store) return `/store/${store}`;
  return '/purchases';
}
