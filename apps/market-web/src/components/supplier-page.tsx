'use client';
import Link from 'next/link';
import { type ReactNode } from 'react';
import { Icon } from './icons';
import { SupplierLogo } from './supplier-logo';
import { t, tabLabel } from '../lib/i18n';

/**
 * Decided 2026-12-29 (owner, issue 167): the top of a supplier's page, the same for connected and
 * Manual suppliers: logo, name, one line about it, and a gear that opens its settings.
 */
export function SupplierHead({
  org,
  name,
  sub,
  settingsHref,
}: {
  org: { type: string; logoUrl?: string | null };
  name: string;
  sub?: ReactNode;
  settingsHref?: string;
}) {
  return (
    <div className="sup-head-row">
      <SupplierLogo key={org.logoUrl} org={org} size={52} />
      <div className="sup-head">
        <h1>{name}</h1>
        {sub ? <span className="muted small">{sub}</span> : null}
      </div>
      {settingsHref ? (
        <Link
          className="btn ghost icon-btn"
          href={settingsHref}
          aria-label={t('Supplier settings')}
          data-testid="supplier-settings"
        >
          <Icon name="gear" size={22} />
        </Link>
      ) : null}
    </div>
  );
}

export type SupplierTab<K extends string> = readonly [
  K,
  string,
  Parameters<typeof Icon>[0]['name'],
];

/** The tabs under the name. `badges` puts a number on a tab, such as unread messages. */
export function SupplierTabs<K extends string>({
  label,
  tabs,
  tab,
  onPick,
  badges,
}: {
  label: string;
  tabs: readonly SupplierTab<K>[];
  tab: K;
  onPick: (k: K) => void;
  badges?: Partial<Record<K, number>>;
}) {
  return (
    <nav className="tabs" role="tablist" aria-label={label}>
      {tabs.map(([k, text, icon]) => {
        const n = tab === k ? 0 : (badges?.[k] ?? 0);
        return (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            className={tab === k ? 'on' : ''}
            onClick={() => onPick(k)}
          >
            <Icon name={icon} size={18} />
            <span>{tabLabel(text)}</span>
            {n ? (
              <span className="tab-badge" aria-label={t('{n} unread', { n })}>
                {n}
              </span>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
