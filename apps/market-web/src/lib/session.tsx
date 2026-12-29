'use client';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  ApiError,
  ensureFresh,
  get,
  patch,
  put,
  refresh,
  SIGNED_OUT,
  session,
  sessionCall,
} from './api';
import { arrive } from './handoff';
import { isLocale, type Locale, setLocale, storedLocale, takePicked } from './i18n';
import { BAKERY_APP_URL } from './links';
import { mark } from './mark';
import {
  captureTelegramLaunch,
  markTelegramSignedOut,
  skipTelegramLaunch,
  type TelegramAccount,
  telegramLaunchUsable,
  telegramSignIn,
} from './telegram-signin';

export type OrgType = 'provider' | 'contractor' | 'distributor';

export interface Membership {
  id: string;
  role: 'admin' | 'employee';
  status: string;
  owner: boolean;
  /** Decided 2026-12-26 (owner): a store's Manager. The role is then 'employee'. */
  manager?: boolean;
  organization: { id: string; name: string; type: OrgType; deletedAt?: string | null };
}

export interface Me {
  id: string;
  name: string;
  email: string | null;
  avatarUrl?: string | null;
  /** False for accounts made through Telegram that never set a password. */
  hasPassword?: boolean;
  /** Decided 2026-12-08: the account's language, shared with the Bakery app. */
  locale?: string;
  memberships: Membership[];
  /** Decided 2026-12-06: the organization opened last in this app or the Bakery app. */
  preferences?: {
    lastOrganizationId?: string | null;
    /** Decided 2026-12-07: this person's order of suppliers, by organization id. */
    supplierOrder?: Record<string, string[]>;
    /** Decided 2026-12-10: smart defaults on (default) or off. */
    smartDefaults?: boolean;
    /** Planned shifts shown in the shift calendar (default) or hidden; shared with the Bakery app. */
    showShiftPlan?: boolean;
  };
}

type RoleOf = Pick<Membership, 'role' | 'manager'> | null | undefined;

/**
 * Decided 2026-12-26 (owner): does the daily work of running the place: an admin, or a store's
 * Manager. What stays with admins (people, organization, payments, expenses, sales reports, shift
 * approvals) asks for role 'admin' instead. The server checks every call.
 */
export const runsStore = (m: RoleOf): boolean => m?.role === 'admin' || isManager(m);
export const isManager = (m: RoleOf): boolean => m?.role === 'employee' && m.manager === true;

/** A bakery (producer) opens in the Bakery app, at that bakery. */
export const bakeryAppLink = (orgId: string) =>
  `${BAKERY_APP_URL}/app?org=${encodeURIComponent(orgId)}`;

const ASKED = 'haydar.store.askedOrg';
/**
 * The organization a link asked for with ?org= (the Bakery app's switcher, a notice). Kept for
 * this tab until the person is signed in, so it still opens after the sign-in page.
 */
function takeAskedFromUrl(): void {
  const url = new URL(window.location.href);
  // On the join page ?org= is the workplace to ask to join, not one to open: taking it away left
  // the staff invite link with no code (decided 2026-12-12).
  if (url.pathname === '/join') return;
  const asked = url.searchParams.get('org');
  if (!asked) return;
  try {
    window.sessionStorage.setItem(ASKED, asked);
  } catch {
    // Storage blocked: the browser's last organization is used instead.
    session.setOrg(asked);
  }
  url.searchParams.delete('org');
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
}
function askedOrg(): string | null {
  try {
    return window.sessionStorage.getItem(ASKED);
  } catch {
    return null;
  }
}
function clearAskedOrg(): void {
  try {
    window.sessionStorage.removeItem(ASKED);
  } catch {
    // Nothing kept.
  }
}
/**
 * Decided 2026-12-06 (owner): the organization opened last, here or in the Bakery app, opens
 * after sign-in in both. The server keeps it because the two apps live on different addresses.
 */
export function rememberLastOrg(id: string): Promise<void> {
  return put<void>('/me/last-organization', { organizationId: id }, { org: null }).catch(
    () => undefined,
  );
}

interface SessionValue {
  me: Me | null;
  ready: boolean;
  /**
   * The organization this browser works in; null until the person picks or creates one. A bakery
   * only while the page sends the person to the Bakery app.
   */
  org: Membership | null;
  /** Active memberships of every type. Producer (bakery) ones open the Bakery app. */
  orgs: Membership[];
  chooseOrg: (id: string) => void;
  reloadMe: () => Promise<Me | null>;
  signOut: () => Promise<void>;
  /** Changes the language now and saves it on the account. */
  setLanguage: (locale: Locale) => void;
  /**
   * Decided 2026-12-13: in the Telegram Mini App, the accounts connected to this Telegram when
   * there are several, so the person picks one; null otherwise.
   */
  telegramAccounts: TelegramAccount[] | null;
  /** Signs in as one of `telegramAccounts`, or (null) goes on to the usual sign-in form. */
  pickTelegramAccount: (id: string | null) => Promise<void>;
}

const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [telegramAccounts, setTelegramAccounts] = useState<TelegramAccount[] | null>(null);

  /** The organization picked on this page; it wins over the server's copy while that saves. */
  const picked = useRef<string | null>(null);

  /**
   * Decided 2026-12-06 (owner): a link's ?org= first, then the organization opened last in either
   * app, then the one last used in this browser, then the first store or distributor. A bakery
   * picked here opens in the Bakery app (app/app/layout.tsx).
   */
  const pick = useCallback((m: Me): void => {
    const active = m.memberships.filter(
      (x) => (x.status === 'active' || x.status === 'approved') && !x.organization.deletedAt,
    );
    const find = (id: string | null | undefined) =>
      id ? active.find((x) => x.organization.id === id) : undefined;
    const lastOrg = m.preferences?.lastOrganizationId ?? null;
    const chosen =
      find(askedOrg()) ??
      find(lastOrg) ??
      find(session.org()) ??
      active.find((x) => x.organization.type !== 'provider') ??
      active[0];
    clearAskedOrg();
    if (!chosen) return;
    const id = chosen.organization.id;
    if (id !== lastOrg) void rememberLastOrg(id);
    picked.current = id;
    session.setOrg(id);
    setOrgId(id);
  }, []);

  const reloadMe = useCallback(async () => {
    try {
      let m = await get<Me>('/me', { org: null });
      // A language picked before signing in is saved to the account; otherwise the account's
      // language applies here too.
      const chosen = takePicked() ? storedLocale() : null;
      if (chosen && chosen !== m.locale) {
        m = await patch<Me>('/me', { locale: chosen }, { org: null }).catch(() => m);
      } else if (isLocale(m.locale)) setLocale(m.locale);
      setMe(m);
      // Only when nothing is picked on this page yet: first load and sign-in.
      if (!picked.current) pick(m);
      return m;
    } catch (e) {
      // Only a refused session signs the person out; a dropped connection keeps them in.
      if (e instanceof ApiError && e.status === 401) {
        session.setAccess(null);
        setMe(null);
      }
      return null;
    }
  }, [pick]);

  useEffect(() => {
    void (async () => {
      takeAskedFromUrl();
      captureTelegramLaunch();
      // Opened from the Bakery app: signed in as the same person (issue 140).
      await arrive();
      if (session.access() || (await refresh())) await reloadMe();
      // Decided 2026-12-13 (owner): no session, but opened as the Telegram Mini App by someone
      // whose Telegram is connected: sign in without the form (never a sign-up).
      else if (telegramLaunchUsable()) {
        const result = await telegramSignIn();
        if (result.kind === 'signed-in') await reloadMe();
        else if (result.kind === 'choose') setTelegramAccounts(result.accounts);
      }
      setOrgId((id) => id ?? session.org());
      setReady(true);
    })();
  }, [reloadMe]);

  // The session ended on the server (signed out elsewhere, password changed, cookie gone): drop
  // the account here too, so the app goes to sign-in instead of showing "Sign in to continue."
  // on every screen while the name still shows under More.
  useEffect(() => {
    const onSignedOut = () => setMe(null);
    window.addEventListener(SIGNED_OUT, onSignedOut);
    return () => window.removeEventListener(SIGNED_OUT, onSignedOut);
  }, []);

  // Keep the access token fresh while the app is open, and renew it the moment the app comes
  // back (a phone wakes, a home-screen app is reopened), before any screen loads its data.
  useEffect(() => {
    if (!me) return;
    const renew = () => {
      if (document.visibilityState === 'visible') void ensureFresh();
    };
    document.addEventListener('visibilitychange', renew);
    window.addEventListener('focus', renew);
    window.addEventListener('pageshow', renew);
    window.addEventListener('online', renew);
    const timer = setInterval(renew, 30_000);
    return () => {
      document.removeEventListener('visibilitychange', renew);
      window.removeEventListener('focus', renew);
      window.removeEventListener('pageshow', renew);
      window.removeEventListener('online', renew);
      clearInterval(timer);
    };
  }, [me]);

  // Decided 2026-12-11 (owner): a deleted organization does not open (restore it first).
  const orgs = (me?.memberships ?? []).filter(
    (m) => (m.status === 'active' || m.status === 'approved') && !m.organization.deletedAt,
  );
  const marketOrgs = orgs.filter((m) => m.organization.type !== 'provider');
  // A bakery is the organization only on its way to the Bakery app (app/app/layout.tsx).
  const org = orgs.find((m) => m.organization.id === orgId) ?? marketOrgs[0] ?? null;

  const chooseOrg = useCallback((id: string) => {
    if (id !== picked.current) void rememberLastOrg(id);
    picked.current = id;
    session.setOrg(id);
    setOrgId(id);
  }, []);

  useEffect(() => {
    if (org && org.organization.id !== session.org()) session.setOrg(org.organization.id);
  }, [org]);

  const signOut = useCallback(async () => {
    // Signed out stays signed out until the Mini App is opened again from the bot.
    markTelegramSignedOut();
    await sessionCall('logout');
    picked.current = null;
    setMe(null);
    setOrgId(null);
  }, []);

  const pickTelegramAccount = useCallback(
    async (id: string | null) => {
      setTelegramAccounts(null);
      if (!id) {
        skipTelegramLaunch();
        return;
      }
      const result = await telegramSignIn(id);
      if (result.kind === 'signed-in') await reloadMe();
    },
    [reloadMe],
  );

  const setLanguage = useCallback((locale: Locale) => {
    setLocale(locale);
    void patch<Me>('/me', { locale }, { org: null })
      .then((m) => setMe(m))
      .catch(() => undefined);
  }, []);

  return (
    <Ctx.Provider
      value={{
        me,
        ready,
        org,
        orgs,
        chooseOrg,
        reloadMe,
        signOut,
        setLanguage,
        telegramAccounts,
        pickTelegramAccount,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useSession(): SessionValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside SessionProvider');
  return v;
}

export const TYPE_LABEL: Record<OrgType, string> = {
  provider: mark('Producer'),
  contractor: mark('Store'),
  distributor: mark('Distributor'),
};

/** Where producer (bakery) organizations open, until the two apps merge (decided 2026-12-04). */
export { BAKERY_APP_URL };
