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
  get,
  patch,
  put,
  refresh,
  type Schemas,
  session,
  sessionCall,
} from './api';
import { arrive, openOtherApp } from './handoff';
import { storeAppLink } from './links';
import { linkPhoneApp, phoneAppOrg, phoneAppSignedOut } from './native';
import { opensInStoreApp, pickOrganization } from './pick-org';

export { opensInStoreApp };

type Me = Schemas['Me'];

/** The English label of an organization type; pass it through t(). */
export const orgTypeLabel = (type: string) =>
  type === 'contractor' ? 'Store' : type === 'distributor' ? 'Distributor' : 'Organization';
/** Opens an organization in the store app, signed in as the same person (issue 140). */
export const openStoreApp = (orgId: string, opts?: { replace?: boolean }) =>
  openOtherApp(storeAppLink(orgId), opts);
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
}

const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [orgId, setOrgId] = useState<string | null>(null);
  /** The organization picked on this page; it wins over the server's copy while that saves. */
  const pickedOrg = useRef<string | null>(null);

  const reload = useCallback(async () => {
    // Tokens written by older versions of this app are removed from browser storage.
    try {
      window.localStorage.removeItem('manorg.tokens');
    } catch {
      // Storage blocked: nothing to clean up.
    }
    // Opened from the store app: signed in as the same person (issue 140).
    await arrive();
    if (!session.access() && !(await refresh())) {
      setMe(null);
      setReady(true);
      return;
    }
    try {
      let data = await get<Me>('/me', { org: null });
      // A language chosen on the sign-in or register page is saved to the account; otherwise the
      // account's language applies on this device.
      const picked = takePicked() ? storedLocale() : null;
      if (picked && picked !== data.locale) {
        data = await patch<Me>('/me', { locale: picked }, { org: null, quiet: true }).catch(
          () => data,
        );
      } else if (isLocale(data.locale)) setLocale(data.locale);
      setMe(data);
      // Decided 2026-12-11 (owner): a deleted organization does not open.
      const active = data.memberships.filter(
        (m) => m.status === 'active' && !m.organization.deletedAt,
      );
      const lastOrg = data.preferences?.lastOrganizationId ?? null;
      const chosen = pickOrganization(active, {
        asked: askedOrg(),
        picked: pickedOrg.current,
        last: lastOrg,
        browser: session.org(),
      });
      clearAskedOrg();
      // Later reloads on this page (after a change, another tab's sign-in) keep this choice.
      pickedOrg.current = chosen?.organization.id ?? null;
      if (chosen && chosen.organization.id !== lastOrg) rememberLastOrg(chosen.organization.id);
      // Distributors (and stores of a bakery's owner) open in the store app.
      if (chosen && opensInStoreApp(chosen.organization.type, active)) {
        // Not ready until that app is open, so no page of this one shows in between.
        setReady(false);
        void openStoreApp(chosen.organization.id, { replace: true });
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
      reload,
      signIn: async (email, password) => {
        await sessionCall('login', { email, password });
        await reload();
      },
      register: async (name, email, password) => {
        await sessionCall('register', { name, email, password });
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
  }, [ready, me, orgId, reload]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside SessionProvider');
  return v;
}
