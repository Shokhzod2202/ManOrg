'use client';
import { type ReactNode } from 'react';
import { storeAppLink } from '../lib/links';
import { openStoreApp } from '../lib/session';

/** Opens an organization in the store app, signed in (issue 140). A new tab uses the plain link. */
export function StoreAppLink({
  orgId,
  className,
  children,
}: {
  orgId: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <a
      className={className}
      href={storeAppLink(orgId)}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        void openStoreApp(orgId);
      }}
    >
      {children}
    </a>
  );
}
