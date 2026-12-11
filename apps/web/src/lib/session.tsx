'use client';

import { isLocale, type Locale, markPicked, setLocale, storedLocale, takePicked } from './i18n';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ACCESS_CHANGED,
  clearTelegramGuest,
  get,
  getTelegramGuest,
  patch,
  post,
  put,
  refresh,
  type Schemas,
  session,
  sessionCall,
  telegramInitData,
  type TelegramGuest,
} from './api';
import { linkPhoneApp, phoneAppOrg, phoneAppSignedOut } from './native';

type Me = Schemas['Me'];

/**
 * Decided 2026-12-06: a wholesale distributor can be created from Settings here, but it works in
 * the store app (store.haydar.store, apps/market-web), which holds its products, price tiers and
 * stores. The Bakery app lists it and opens it there.
 */
export const STORE_APP_URL = process.env.NEXT_PUBLIC_STORE_APP_URL ?? 'https://store.haydar.store';
/**
 * Decided 2026-12-06 (owner): an account that runs a bakery and a store gets the store in the store
 * app, never in this app's old store view. Store-only accounts keep the old view until the store
 * app can confirm bakery deliveries, report a wrong one and add to an order.
 */
export function opensInStoreApp(
  type: string,
  memberships: readonly { status: string; organization: { type: string } }[] | undefined,
): boolean {
  if (type === 'distributor') return true;
  if (type !== 'contractor') return false;
  return (memberships ?? []).some(
    (m) => m.status === 'active' && m.organization.type === 'provider',
  );
}
/** The English label of an organization type; pass it through t(). */
export const orgTypeLabel = (type: string) =>
  type === 'contractor' ? 'Store' : type === 'distributor' ? 'Distributor' : 'Organization';
/** The store app, opened in the given organization. */
export const storeAppLink = (orgId: string) =>
  `${STORE_APP_URL}/app?org=${encodeURIComponent(orgId)}`;
type Membership = Me['memberships'][number];

const ASKED = 'manorg.askedOrg';
/**
 * The organization a link asked for with ?org= (the store app's switcher, a notice). Kept for this
 * tab until the person is signed in, so it still opens after the sign-in page.
 */
function askedOrg(): string | null {
  const fromUrl = new URLSearchParams(window.location.search).get('org');
  try {
    if (fromUrl) window.sessionStorage.setItem(ASKED, fromUrl);
    return fromUrl ?? window.sessionStorage.getItem(ASKED);
  } catch {
    return fromUrl;
  }
}
function clearAskedOrg(): void {
  try {
    window.sessionStorage.removeItem(ASKED);
  } catch {
    // Storage blocked: nothing kept.
  }
}
/**
 * Decided 2026-12-06 (owner): the organization opened last, in this app or the store app, opens
 * after sign-in in both. The server keeps it because the two apps live on different addresses.
 */
function rememberLastOrg(id: string): void {
  void put('/me/last-organization', { organizationId: id }, { org: null, quiet: true }).catch(
    () => undefined,
  );
}
export type Actor = 'employee' | 'org_admin' | 'contractor_admin';

interface SessionValue {
  ready: boolean;
  me: Me | null;
  /** The active membership in the chosen organization, if any. */
  membership: Membership | null;
  actor: Actor | null;
  /** An admin of the chosen organization, a bakery or a contractor (decided 2026-11-29). */
  admin: boolean;
  /** The chosen organization sells (a bakery); contractors buy. */
  provider: boolean;
  orgId: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  signOut: () => void;
  reload: () => Promise<void>;
  chooseOrg: (id: string) => void;
  setOrdersView: (view: 'list' | 'matrix' | 'products') => Promise<void>;
  /** Decided 2026-11-30: custom order, A to Z, or by product type; kept on the account. */
  setProductSort: (sort: 'custom' | 'name' | 'type') => Promise<void>;
  /** Decided 2026-11-28: show or hide planned shifts on the Shifts page; kept on the account. */
  setShowShiftPlan: (show: boolean) => Promise<void>;
  /** Changes the language here and, when signed in, on the account (phase 3). */
  setLanguage: (locale: Locale) => void;
  /** Present inside Telegram when this Telegram is not yet connected to an account. */
  telegramGuest: TelegramGuest | null;
  /** After email sign-in, if this Telegram could not be connected. */
  telegramLinkWarning: string | null;
}

const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [telegramGuest, setTelegramGuest] = useState<TelegramGuest | null>(null);
  const [telegramLinkWarning, setTelegramLinkWarning] = useState<string | null>(null);
  /** The organization picked on this page; it wins over the server's copy while that saves. */
  const pickedOrg = useRef<string | null>(null);

  const reload = useCallback(async () => {
    // Tokens written by older versions of this app are removed from browser storage.
    try {
      window.localStorage.removeItem('manorg.tokens');
    } catch {
      // Storage blocked: nothing to clean up.
    }
    if (!session.access() && !(await refresh())) {
      setMe(null);
      setTelegramGuest(getTelegramGuest());
      setReady(true);
      return;
    }
    try {
      let data = await get<Me>('/me', { org: null });
      const initData = telegramInitData();
      if (initData && !data.telegramUserId) {
        await post('/auth/telegram/link', { initData }, { org: null }).catch(() => undefined);
        data = await get<Me>('/me', { org: null }).catch(() => data);
      }
      setTelegramGuest(null);
      clearTelegramGuest();
      // A language chosen on the sign-in or register page is saved to the account; otherwise the
      // account's language applies on this device.
      const picked = takePicked() ? storedLocale() : null;
      if (picked && picked !== data.locale) {
        data = await patch<Me>('/me', { locale: picked }, { org: null, quiet: true }).catch(
          () => data,
        );
      } else if (isLocale(data.locale)) setLocale(data.locale);
      setMe(data);
      // Decided 2026-12-06 (owner): a link's ?org= first, then the organization opened last in
      // either app, then the one last used in this browser, then the first bakery.
      // Decided 2026-12-11 (owner): a deleted organization does not open.
      const active = data.memberships.filter(
        (m) => m.status === 'active' && !m.organization.deletedAt,
      );
      const find = (id: string | null | undefined) =>
        id ? active.find((m) => m.organization.id === id) : undefined;
      const lastOrg = data.preferences?.lastOrganizationId ?? null;
      const chosen =
        find(askedOrg()) ??
        find(pickedOrg.current) ??
        find(lastOrg) ??
        find(session.org()) ??
        active.find((m) => !opensInStoreApp(m.organization.type, active)) ??
        active[0];
      clearAskedOrg();
      // Later reloads on this page (after a change, another tab's sign-in) keep this choice.
      pickedOrg.current = chosen?.organization.id ?? null;
      if (chosen && chosen.organization.id !== lastOrg) rememberLastOrg(chosen.organization.id);
      // Distributors (and stores of a bakery's owner) open in the store app.
      if (chosen && opensInStoreApp(chosen.organization.type, active)) {
        window.location.replace(storeAppLink(chosen.organization.id));
        return;
      }
      setOrgId(chosen?.organization.id ?? null);
      session.setOrg(chosen?.organization.id ?? null);
      void linkPhoneApp(data.id, chosen?.organization.id ?? null);
      setReady(true);
      return;
    } catch {
      session.setAccess(null);
      setMe(null);
    }
    setReady(true);
  }, []);

  useEffect(() => {
    const tg = (window as { Telegram?: { WebApp?: { ready?: () => void; expand?: () => void } } })
      .Telegram?.WebApp;
    tg?.ready?.();
    tg?.expand?.();
    void reload();
  }, [reload]);

  // Decided 2026-11-26: roles change while the app is open (an admin is made an employee, or
  // removed). Re-read the account when the person comes back to the app, every minute while it is
  // open, and right after the server refuses something, so menus match what the server allows.
  const recheck = useCallback(async () => {
    if (!session.access()) return;
    try {
      setMe(await get<Me>('/me', { org: null }));
    } catch {
      // Offline or signed out: the next call handles it.
    }
  }, []);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void recheck();
    };
    const onRefused = () => void recheck();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    window.addEventListener(ACCESS_CHANGED, onRefused);
    const timer = setInterval(() => void recheck(), 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener(ACCESS_CHANGED, onRefused);
      clearInterval(timer);
    };
  }, [recheck]);

  const value = useMemo<SessionValue>(() => {
    const membership =
      me?.memberships.find(
        (m) =>
          m.status === 'active' &&
          !m.organization.deletedAt &&
          m.organization.id === orgId &&
          !opensInStoreApp(m.organization.type, me.memberships),
      ) ?? null;
    // Decided 2026-11-29: contractors have employees too.
    const actor: Actor | null = membership
      ? membership.role === 'employee'
        ? 'employee'
        : membership.organization.type === 'contractor'
          ? 'contractor_admin'
          : 'org_admin'
      : null;
    return {
      ready,
      me,
      membership,
      actor,
      admin: membership?.role === 'admin',
      provider: membership?.organization.type === 'provider',
      orgId,
      telegramGuest,
      telegramLinkWarning,
      reload,
      signIn: async (email, password) => {
        const warning = await sessionCall('login', {
          email,
          password,
          initData: telegramInitData() ?? undefined,
        });
        setTelegramLinkWarning(warning ?? null);
        await reload();
      },
      register: async (name, email, password) => {
        const warning = await sessionCall('register', {
          name,
          email,
          password,
          initData: telegramInitData() ?? undefined,
        });
        setTelegramLinkWarning(warning ?? null);
        // A new account starts in the language this browser shows.
        markPicked();
        await reload();
      },
      signOut: () => {
        phoneAppSignedOut();
        void sessionCall('logout');
        session.setOrg(null);
        pickedOrg.current = null;
        setMe(null);
        setOrgId(null);
        setTelegramLinkWarning(null);
        setTelegramGuest(getTelegramGuest());
      },
      chooseOrg: (id) => {
        pickedOrg.current = id;
        if (id !== orgId) rememberLastOrg(id);
        phoneAppOrg(id);
        session.setOrg(id);
        setOrgId(id);
      },
      setProductSort: async (sort) => {
        if (me) setMe({ ...me, preferences: { ...me.preferences, productSort: sort } });
        const updated = await patch<Me>(
          '/me',
          { preferences: { productSort: sort } },
          { org: null },
        );
        setMe(updated);
      },
      setShowShiftPlan: async (show) => {
        if (me) setMe({ ...me, preferences: { ...me.preferences, showShiftPlan: show } });
        const updated = await patch<Me>(
          '/me',
          { preferences: { showShiftPlan: show } },
          { org: null },
        );
        setMe(updated);
      },
      setOrdersView: async (view) => {
        const updated = await patch<Me>(
          '/me',
          { preferences: { ordersView: view } },
          { org: null },
        );
        setMe(updated);
      },
      setLanguage: (locale) => {
        setLocale(locale);
        if (me)
          void patch<Me>('/me', { locale }, { org: null })
            .then(setMe)
            .catch(() => undefined);
      },
    };
  }, [ready, me, orgId, reload, telegramGuest, telegramLinkWarning]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside SessionProvider');
  return v;
}
