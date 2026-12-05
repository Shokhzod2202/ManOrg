'use client';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { ApiError, get, refresh, session, sessionCall } from './api';

export interface Admin {
  userId: string;
  name: string;
  role: string;
}

interface Value {
  admin: Admin | null;
  /** Signed in, but the account is not a system admin (the API answers 404). */
  notAdmin: boolean;
  ready: boolean;
  check: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<Value | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [admin, setAdmin] = useState<Admin | null>(null);
  const [notAdmin, setNotAdmin] = useState(false);
  const [ready, setReady] = useState(false);

  const check = useCallback(async () => {
    try {
      setAdmin(await get<Admin>('/platform-admin/me', { org: null }));
      setNotAdmin(false);
    } catch (e) {
      setAdmin(null);
      setNotAdmin(e instanceof ApiError && e.status === 404);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      if (session.access() || (await refresh())) await check();
      setReady(true);
    })();
  }, [check]);

  const signOut = useCallback(async () => {
    await sessionCall('logout');
    setAdmin(null);
    setNotAdmin(false);
  }, []);

  return <Ctx.Provider value={{ admin, notAdmin, ready, check, signOut }}>{children}</Ctx.Provider>;
}

export function useSession(): Value {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside SessionProvider');
  return v;
}

export const TYPE_LABEL: Record<string, string> = {
  provider: 'Producer',
  contractor: 'Store',
  distributor: 'Distributor',
};
