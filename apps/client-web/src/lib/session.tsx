'use client';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { ApiError, ensureFresh, get, patch, refresh, SIGNED_OUT, sessionCall } from './api';
import { isLocale, type Locale, setLocale, storedLocale, takePicked } from './i18n';

/** The signed-in client (GET /client/me). */
export interface ClientMe {
  id: string;
  name: string;
  email: string | null;
  locale: string | null;
  phone: string;
  phoneVerified: boolean;
  /** Decided 2026-12-10: the sender name the client's bank shows; offered on each transfer. */
  bankHolderName?: string;
}

interface SessionValue {
  me: ClientMe | null;
  ready: boolean;
  /**
   * Signed in with an account that is not a client account (a store or bakery account). The
   * client app does not open for it; the screen says so (MANUAL: a client is a separate account).
   */
  notClient: boolean;
  /**
   * Decided 2026-12-15 (owner, guest mode): no one is signed in. The app still opens; what needs
   * an account is greyed out.
   */
  guest: boolean;
  reloadMe: () => Promise<ClientMe | null>;
  signOut: () => Promise<void>;
  /** Changes the language now and saves it on the account. */
  setLanguage: (locale: Locale) => void;
}

const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<ClientMe | null>(null);
  const [ready, setReady] = useState(false);
  const [notClient, setNotClient] = useState(false);

  const reloadMe = useCallback(async (): Promise<ClientMe | null> => {
    try {
      const m = await get<ClientMe>('/client/me');
      setNotClient(false);
      setMe(m);
      // A language picked before signing in is saved to the account; otherwise the account's
      // language applies here too.
      if (takePicked()) {
        const l = storedLocale();
        if (l && l !== m.locale) void patch('/me', { locale: l }).catch(() => undefined);
      } else if (isLocale(m.locale)) setLocale(m.locale);
      return m;
    } catch (e) {
      setMe(null);
      if (e instanceof ApiError && e.status === 403) setNotClient(true);
      return null;
    }
  }, []);

  useEffect(() => {
    let live = true;
    void (async () => {
      if (await refresh()) await reloadMe();
      if (live) setReady(true);
    })();
    const out = () => {
      setMe(null);
      setNotClient(false);
    };
    // A phone woken after a long sleep renews the token before the screen asks for data.
    const wake = () => {
      if (document.visibilityState === 'visible') void ensureFresh();
    };
    window.addEventListener(SIGNED_OUT, out);
    document.addEventListener('visibilitychange', wake);
    return () => {
      live = false;
      window.removeEventListener(SIGNED_OUT, out);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [reloadMe]);

  const signOut = useCallback(async () => {
    await sessionCall('logout');
    setMe(null);
    setNotClient(false);
  }, []);

  const setLanguage = useCallback(
    (l: Locale) => {
      setLocale(l);
      if (me) void patch('/me', { locale: l }).catch(() => undefined);
    },
    [me],
  );

  return (
    <Ctx.Provider
      value={{
        me,
        ready,
        notClient,
        guest: ready && !me && !notClient,
        reloadMe,
        signOut,
        setLanguage,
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
