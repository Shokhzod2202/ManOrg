'use client';

import {
  Admins,
  BusinessDetails,
  Documents,
  NameAndLogo,
  type Profile,
} from '../../../components/org-parts';
import {
  type Access,
  AgentKeys,
  ConnectAi,
  ApplyToProvider,
  BakeryLocation,
  type Bot,
  OrderChangeSettings,
  Switches,
  TelegramGroups,
  WallLinks,
  WhoWorksShifts,
} from '../../../components/settings-parts';
import { JoinOrganization, MyOrganizations } from '../../../components/join-org';
import { ErrorBox, Loading, PageHead } from '../../../components/ui';
import { useState } from 'react';
import { useSession } from '../../../lib/session';
import { useApi } from '../../../lib/use-api';
import { t } from '../../../lib/i18n';

/**
 * Decided 2026-12-10 (owner, docs/store/CATALOG-AND-ORGANIZATION.md ORG-1 to ORG-10): everything
 * about the organization, for its admins: name and logo, business details, documents, admins and
 * owners, location, employee access, who works shifts, and the bakery's order changes, wall
 * screens, Telegram groups, API keys and bot permissions. Personal settings stay in Settings.
 */
export default function OrganizationPage() {
  const s = useSession();
  const profile = useApi<Profile>(s.admin ? '/market/profile' : null);
  const [joined, setJoined] = useState(0);
  // Decided 2026-12-11 (owner): everyone sees their organizations and can join another one;
  // the organization's own settings stay for its admins.
  const mine = (
    <>
      <MyOrganizations refreshKey={joined} />
      <JoinOrganization onSent={() => setJoined((n) => n + 1)} />
    </>
  );
  if (!s.admin)
    return (
      <div className="page" data-testid="organization">
        <PageHead title={t('Organization management')} />
        {mine}
      </div>
    );
  const bakery = s.actor === 'org_admin' && s.membership?.organization.type === 'provider';
  return (
    <div className="page" data-testid="organization">
      <PageHead title={t('Organization management')} />
      {mine}
      {profile.loading && !profile.data ? <Loading /> : null}
      {profile.error ? (
        <ErrorBox error={profile.error} onRetry={() => void profile.reload()} />
      ) : null}
      {profile.data ? (
        <>
          <NameAndLogo p={profile.data} onSaved={(p) => profile.setData(p)} />
          <BusinessDetails
            key={profile.data.version}
            p={profile.data}
            onSaved={(p) => profile.setData(p)}
          />
        </>
      ) : null}
      <Documents />
      <Admins />
      <BakeryLocation />
      <Switches<Access>
        title={t('Employee access')}
        path="/organization/employee-access"
        // A contractor's employees never see its orders, deliveries or money.
        only={s.provider ? undefined : ['allShifts', 'outputAll', 'ingredientPrices']}
      />
      <WhoWorksShifts />
      {s.provider ? <OrderChangeSettings /> : null}
      {bakery ? <WallLinks /> : null}
      {bakery ? <TelegramGroups /> : null}
      {/* Decided 2026-11-30: owners of contractor organizations make keys for their side too. */}
      {/* Decided 2026-12-25 (owner): the MCP connector, as in the store and distributor apps. */}
      {s.membership?.owner ? <ConnectAi /> : null}
      {s.membership?.owner ? <AgentKeys contractor={!s.provider} /> : null}
      {s.actor === 'org_admin' && s.membership?.owner ? (
        <Switches<Bot>
          title={t('Bot permissions')}
          sub={t(
            'The AI bot acts like an admin. It never deletes, creates organizations or changes these switches.',
          )}
          path="/organization/bot-access"
        />
      ) : null}
      {s.actor === 'contractor_admin' ? <ApplyToProvider /> : null}
    </div>
  );
}
