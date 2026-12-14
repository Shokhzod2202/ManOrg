'use client';
import { JoinLinkCard } from '../../../../components/join-link';
import { StoreGroups } from '../../../../components/store-groups';
import { Loaded, PageHead } from '../../../../components/ui';
import { get } from '../../../../lib/api';
import type { Customer } from '../../../../lib/stores';
import { useLoad } from '../../../../lib/use-load';
import { t } from '../../../../lib/i18n';

/**
 * Decided 2026-12-15 (owner): More → Store settings, for the distributor's admins. What is set
 * once in months lives here, away from the Stores tab: the join link for new stores and the store
 * groups that promotions are shown to. The server checks each call as before.
 */
export default function StoreSettings() {
  const stores = useLoad(() => get<{ items: Customer[] }>('/market/customers'));
  return (
    <div className="stack">
      <PageHead
        title={t('Store settings')}
        sub={t('The join link for new stores, and your store groups.')}
      />
      <JoinLinkCard />
      <Loaded state={stores}>
        {(d) => (
          <StoreGroups
            stores={d.items
              .filter((x) => x.status === 'approved')
              .map((x) => ({ id: x.organization.id, name: x.organization.name }))}
          />
        )}
      </Loaded>
    </div>
  );
}
