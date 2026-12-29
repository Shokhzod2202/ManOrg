import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { signInRequest } from '../shared';
import { api, ApiError, copies, onSignedOut, WHO } from './api';
import { onAwake } from './awake';
import { scans } from './basket';
import { db } from './db';
import { getLocale, isLocale, type Locale, setLocale } from './i18n';
import { forgetPush, registerPush } from './push';
import { forgetStore } from './store-choice';
import { tokens } from './tokens';

export interface ClientMe {
  id: string;
  name: string;
  email: string | null;
  locale: string | null;
  phone: string;
  phoneVerified: boolean;
  bankHolderName?: string;
}

interface Session {
  me: ClientMe | null;
  ready: boolean;
  /** Signed in with a store or bakery account that has not started shopping yet. */
  notClient: boolean;
  /** No one is signed in: the app still opens, and what needs an account asks to sign in. */
  guest: boolean;
  signIn: (id: string, password: string) => Promise<ClientMe | null>;
  signUp: (body: { name: string; email: string; password: string; phone: string }) => Promise<void>;
  reloadMe: () => Promise<ClientMe | null>;
  signOut: () => Promise<void>;
  setLanguage: (l: Locale) => void;
}
const Ctx = createContext<Session | null>(null);
const LOCALE = 'locale';
const PICKED = 'locale.picked';
const INSTALLED = 'installed';

function applyLocale(l: Locale) {
  setLocale(l);
  db.set(LOCALE, l);
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<ClientMe | null>(null);
  const [ready, setReady] = useState(false);
  const [notClient, setNotClient] = useState(false);

  const reloadMe = useCallback(async (): Promise<ClientMe | null> => {
    try {
      const m = await api.get<ClientMe>('/client/me');
      // Another person's copies and waiting scans are never shown or sent for this one.
      if (db.get(WHO) !== m.id) {
        await copies.clear();
        await scans.clear();
        db.set(WHO, m.id);
      }
      void copies.write('/client/me', m);
      setNotClient(false);
      setMe(m);
      // A language picked before signing in is saved to the account; else the account's applies.
      if (db.get(PICKED)) {
        db.set(PICKED, null);
        if (m.locale !== getLocale())
          void api.patch('/me', { locale: getLocale() }).catch(() => undefined);
      } else if (isLocale(m.locale)) applyLocale(m.locale);
      void registerPush();
      return m;
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        setMe(null);
        setNotClient(true);
        return null;
      }
      // No answer: the person is still signed in, and the saved copies open.
      const saved =
        e instanceof ApiError && e.status !== 401
          ? await copies.read<ClientMe>('/client/me')
          : null;
      setMe(saved?.data ?? null);
      return saved?.data ?? null;
    }
  }, []);

  useEffect(() => {
    let live = true;
    void (async () => {
      // An iPhone keeps the Keychain when an app is removed: a fresh install starts signed out.
      if (!db.get(INSTALLED)) {
        await tokens.write(null).catch(() => undefined);
        db.set(INSTALLED, '1');
      }
      await scans.load();
      if (await tokens.read().catch(() => null)) {
        const r = await api.refresh();
        if (r !== 'signed-out') await reloadMe();
      }
      if (live) setReady(true);
    })();
    const off = onSignedOut(() => {
      setMe(null);
      setNotClient(false);
      db.set(WHO, null);
      void copies.clear();
      void scans.clear();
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

  const signIn = useCallback(
    async (id: string, password: string) => {
      const req = signInRequest(id, password);
      await api.signIn(req.action === 'login' ? '/auth/login' : '/client/auth/sign-in', req.body);
      return reloadMe();
    },
    [reloadMe],
  );
  const signUp = useCallback<Session['signUp']>(
    async (b) => {
      const email = b.email.trim();
      await api.signIn('/client/auth/sign-up', {
        name: b.name.trim(),
        password: b.password,
        phone: b.phone,
        ...(email ? { email } : {}),
      });
      await reloadMe();
    },
    [reloadMe],
  );
  const signOut = useCallback(async () => {
    await forgetPush();
    forgetStore();
    await api.signOut();
  }, []);
  const setLanguage = useCallback(
    (l: Locale) => {
      applyLocale(l);
      if (me) void api.patch('/me', { locale: l }).catch(() => undefined);
      else db.set(PICKED, '1');
    },
    [me],
  );

  const value = useMemo<Session>(
    () => ({
      me,
      ready,
      notClient,
      guest: ready && !me && !notClient,
      signIn,
      signUp,
      reloadMe,
      signOut,
      setLanguage,
    }),
    [me, ready, notClient, signIn, signUp, reloadMe, signOut, setLanguage],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside SessionProvider');
  return v;
}

/** The language chosen on this phone before, else the phone's own. */
export function startLocale(phoneLanguages: string[]): void {
  const saved = db.get(LOCALE);
  if (isLocale(saved)) return setLocale(saved);
  setLocale(phoneLanguages.find(isLocale) ?? 'en');
}
