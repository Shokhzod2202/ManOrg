import { type Href, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { menuFor } from './menu';
import { orgId } from './org';
import { useSession } from './session';

/** The five places of the tab bar. What each one shows comes from the organization's menu. */
export const SLOTS = ['first', 'second', 'third', 'fourth', 'fifth'] as const;

/** Opens a page by its website address: a tab when it is one, else on top with a way back. */
export function useOpen() {
  const router = useRouter();
  const { org, orgs, chooseOrg } = useSession();
  return useCallback(
    (path: string, inOrg?: string | null) => {
      const there = inOrg ? orgs.find((m) => m.organization.id === inOrg) : undefined;
      if (there && there.organization.id !== orgId()) {
        router.dismissTo('/first');
        chooseOrg(there.organization.id);
      }
      const now = there ?? org;
      if (!now) return;
      const slot = menuFor(now).tabs.findIndex((i) => i.path === path);
      if (slot >= 0) router.dismissTo(`/${SLOTS[slot]!}` as Href);
      else if (path === '/app/settings') router.push('/settings');
      else if (path === '/app/notifications') router.push('/notifications');
      else router.push({ pathname: '/page', params: { path } });
    },
    [router, org, orgs, chooseOrg],
  );
}
