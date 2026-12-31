import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  api,
  ApiError,
  copies,
  db,
  forgetProof,
  forgetPush,
  getLocale,
  isLocale,
  type Locale,
  onAwake,
  onSignedOut,
  registerPush,
  setLocale,
  tokens,
  WHO,
} from '@manorg/app-native';
import type { BoardView, ProductSort } from '../shared';
import { arrivalState, stopArrival } from './arrival';
import { type Membership, openOrgs, pickOrg } from './menu';
import { orgId, setOrgId } from './org';
import { clearOutbox, loadOutbox } from './outbox';

export interface Me {
  id: string;
  name: string;
  email: string | null;
  locale: string | null;
  memberships: Membership[];
  preferences?: {
    lastOrganizationId?: string | null;
    smartDefaults?: boolean;
    supplierOrder?: Record<string, string[]>;
    showShiftPlan?: boolean;
    /** How a producer's order board and product lists look for this person. */
    ordersView?: BoardView;
    productSort?: ProductSort;
  };
}

interface Session {
  me: Me | null;
  ready: boolean;
  /** Where the person works now; null when they are in no organization yet. */
  org: Membership | null;
  orgs: Membership[];
  chooseOrg: (id: string) => void;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (name: string, email: string, password: string) => Promise<void>;
  reloadMe: () => Promise<Me | null>;
  signOut: () => Promise<void>;
  setLanguage: (l: Locale) => void;
}
const Ctx = createContext<Session | null>(null);
const LOCALE = 'locale';
const PICKED = 'locale.picked';
const INSTALLED = 'installed';
const ORG = 'org';

function applyLocale(l: Locale) {
  setLocale(l);
  db.set(LOCALE, l);
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const [org, setOrg] = useState<Membership | null>(null);

  /** Keeps the organization that is open; the last one, here or on a website, when none is. */
  const settle = useCallback((m: Me) => {
    const next = pickOrg(
      openOrgs(m.memberships),
      orgId(),
      m.preferences?.lastOrganizationId,
      db.get(ORG),
    );
    setOrgId(next?.organization.id ?? null);
    setOrg(next);
  }, []);

  const reloadMe = useCallback(async (): Promise<Me | null> => {
    try {
      const m = await api.get<Me>('/me', { org: null });
      // Another person's copies and waiting work are never shown or sent for this one.
      if (db.get(WHO) !== m.id) {
        await copies.clear();
        await clearOutbox();
        db.set(WHO, m.id);
      }
      void copies.write('/me', m);
      settle(m);
      setMe(m);
      // A language picked before signing in is saved to the account; else the account's applies.
      if (db.get(PICKED)) {
        db.set(PICKED, null);
        if (m.locale !== getLocale())
          void api.patch('/me', { locale: getLocale() }, { org: null }).catch(() => undefined);
      } else if (isLocale(m.locale)) applyLocale(m.locale);
      void registerPush();
      return m;
    } catch (e) {
      // No answer: the person is still signed in, and the saved copies open.
      const saved = e instanceof ApiError && e.status !== 401 ? await copies.read<Me>('/me') : null;
      if (saved) settle(saved.data);
      setMe(saved?.data ?? null);
      return saved?.data ?? null;
    }
  }, [settle]);

  useEffect(() => {
    let live = true;
    void (async () => {
      // An iPhone keeps the Keychain when an app is removed: a fresh install starts signed out.
      if (!db.get(INSTALLED)) {
        await tokens.write(null).catch(() => undefined);
        db.set(INSTALLED, '1');
      }
      await loadOutbox();
      if (await tokens.read().catch(() => null)) {
        const r = await api.refresh();
        if (r !== 'signed-out') await reloadMe();
      }
      if (live) setReady(true);
    })();
    const off = onSignedOut(() => {
      forgetProof();
      setMe(null);
      setOrg(null);
      setOrgId(null);
      db.set(WHO, null);
      db.set(ORG, null);
      void stopArrival().catch(() => undefined);
      void copies.clear();
      void clearOutbox();
    });
    const awake = onAwake(() => {
      if (api.hasAccess()) void api.ensureFresh();
    });
    return () => {
      live = false;
      off();
      awake();
    };
  }, [reloadMe]);

  // Watches for the workplace that is open, when the person turned the reminder on.
  const here = org?.organization.id;
  useEffect(() => {
    if (here) void arrivalState(here).catch(() => undefined);
  }, [here]);

  const chooseOrg = useCallback(
    (id: string) => {
      const next = openOrgs(me?.memberships ?? []).find((m) => m.organization.id === id);
      if (!next || id === orgId()) return;
      setOrgId(id);
      db.set(ORG, id);
      setOrg(next);
      // The websites open on it too.
      void api
        .put('/me/last-organization', { organizationId: id }, { org: null })
        .catch(() => undefined);
    },
    [me],
  );
  const signIn = useCallback(
    async (email: string, password: string) => {
      await api.signIn('/auth/login', { email: email.trim(), password });
      await reloadMe();
    },
    [reloadMe],
  );
  const signUp = useCallback(
    async (name: string, email: string, password: string) => {
      db.set(PICKED, '1');
      await api.signIn('/auth/register', { name: name.trim(), email: email.trim(), password });
      await reloadMe();
    },
    [reloadMe],
  );
  const signOut = useCallback(async () => {
    await forgetPush();
    await api.signOut();
  }, []);
  const setLanguage = useCallback(
    (l: Locale) => {
      applyLocale(l);
      if (me) void api.patch('/me', { locale: l }, { org: null }).catch(() => undefined);
      else db.set(PICKED, '1');
    },
    [me],
  );

  const value = useMemo<Session>(
    () => ({
      me,
      ready,
      org,
      orgs: openOrgs(me?.memberships ?? []),
      chooseOrg,
      signIn,
      signUp,
      reloadMe,
      signOut,
      setLanguage,
    }),
    [me, ready, org, chooseOrg, signIn, signUp, reloadMe, signOut, setLanguage],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside SessionProvider');
  return v;
}

/** For screens that only open inside an organization. */
export function useOrg(): Membership {
  const { org } = useSession();
  if (!org) throw new Error('No organization is open');
  return org;
}

/** The language chosen on this phone before, else the phone's own. */
export function startLocale(phoneLanguages: string[]): void {
  const saved = db.get(LOCALE);
  if (isLocale(saved)) return setLocale(saved);
  setLocale(phoneLanguages.find(isLocale) ?? 'en');
}
