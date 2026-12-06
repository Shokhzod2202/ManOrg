'use client';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { ApiError, ensureFresh, get, refresh, SIGNED_OUT, session, sessionCall } from './api';

export type OrgType = 'provider' | 'contractor' | 'distributor';

export interface Membership {
  id: string;
  role: 'admin' | 'employee';
  status: string;
  owner: boolean;
  organization: { id: string; name: string; type: OrgType };
}

export interface Me {
  id: string;
  name: string;
  email: string | null;
  memberships: Membership[];
}

interface SessionValue {
  me: Me | null;
  ready: boolean;
  /** The organization this browser works in; null until the person picks or creates one. */
  org: Membership | null;
  /** Active memberships of every type. Producer (bakery) ones open the Bakery app. */
  orgs: Membership[];
  chooseOrg: (id: string) => void;
  reloadMe: () => Promise<Me | null>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const [orgId, setOrgId] = useState<string | null>(null);

  const reloadMe = useCallback(async () => {
    try {
      const m = await get<Me>('/me', { org: null });
      setMe(m);
      return m;
    } catch (e) {
      // Only a refused session signs the person out; a dropped connection keeps them in.
      if (e instanceof ApiError && e.status === 401) {
        session.setAccess(null);
        setMe(null);
      }
      return null;
    }
  }, []);

  useEffect(() => {
    void (async () => {
      // Decided 2026-12-06: the Bakery app opens a distributor or store it just created with
      // ?org=<id>. Remember it before sign-in so the person lands in that organization.
      const url = new URL(window.location.href);
      const asked = url.searchParams.get('org');
      if (asked) {
        session.setOrg(asked);
        url.searchParams.delete('org');
        window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      }
      if (session.access() || (await refresh())) await reloadMe();
      setOrgId(session.org());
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

  const orgs = (me?.memberships ?? []).filter(
    (m) => m.status === 'active' || m.status === 'approved',
  );
  const marketOrgs = orgs.filter((m) => m.organization.type !== 'provider');
  const org = marketOrgs.find((m) => m.organization.id === orgId) ?? marketOrgs[0] ?? null;

  const chooseOrg = useCallback((id: string) => {
    session.setOrg(id);
    setOrgId(id);
  }, []);

  useEffect(() => {
    if (org && org.organization.id !== session.org()) session.setOrg(org.organization.id);
  }, [org]);

  const signOut = useCallback(async () => {
    await sessionCall('logout');
    setMe(null);
    setOrgId(null);
  }, []);

  return (
    <Ctx.Provider value={{ me, ready, org, orgs, chooseOrg, reloadMe, signOut }}>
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
  provider: 'Producer',
  contractor: 'Store',
  distributor: 'Distributor',
};

/** Where producer (bakery) organizations open, until the two apps merge (decided 2026-12-04). */
export const BAKERY_APP_URL = process.env.NEXT_PUBLIC_BAKERY_APP_URL ?? 'https://haydar.store';
