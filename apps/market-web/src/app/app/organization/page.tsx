'use client';
import {
  AdminsSection,
  NameAndLogoSection,
  type Profile,
  ProfileForm,
} from '../../../components/org-sections';
import { EmployeeAccessSection, LocationSection } from '../../../components/settings-sections';
import Link from 'next/link';
import { useState } from 'react';
import { AutoStockInSection } from '../../../components/auto-stock-in';
import { NearExpiryDays } from '../../../components/near-expiry';
import { JoinOrganization, MyOrganizations } from '../../../components/join-org';
import { MyDocuments } from '../../../components/shared-docs';
import { Loaded, PageHead } from '../../../components/ui';
import { get } from '../../../lib/api';
import { useSession } from '../../../lib/session';
import { useLoad } from '../../../lib/use-load';
import { t } from '../../../lib/i18n';

/**
 * Decided 2026-12-10 (owner, docs/store/CATALOG-AND-ORGANIZATION.md ORG-1 to ORG-10): everything
 * about the organization in one place, for its admins: name and logo, business details,
 * documents shared with partners, admins and owners, and for stores the shop location, employee
 * access. Decided 2026-12-26 (owner): store admins log no hours, so who works shifts is a matter of
 * roles (People: Staff and Managers do), not a switch here. Personal settings stay in Settings. Decided 2026-12-12 (owner):
 * stores also turn Auto Stock In on or off here.
 */
export default function OrganizationManagement() {
  const { org } = useSession();
  const [joined, setJoined] = useState(0);
  const admin = org?.role === 'admin';
  const profile = useLoad(
    () => (admin ? get<Profile>('/market/profile') : Promise.resolve(null as Profile | null)),
    [admin],
  );
  if (!org) return null;
  const store = org.organization.type === 'contractor';
  // Decided 2026-12-11 (owner): everyone sees their organizations and can join another one;
  // the organization's own settings stay for its admins.
  const mine = (
    <>
      <MyOrganizations refreshKey={joined} />
      <JoinOrganization onSent={() => setJoined((n) => n + 1)} />
    </>
  );
  if (!admin)
    return (
      <div className="stack" data-testid="organization">
        <PageHead title={t('Organization management')} />
        {mine}
      </div>
    );
  return (
    <div className="stack" data-testid="organization">
      <PageHead title={t('Organization management')} />
      {mine}
      <Loaded state={profile}>
        {(p) =>
          p ? (
            <>
              <NameAndLogoSection p={p} onSaved={(n) => profile.setData(n)} />
              <ProfileForm key={p.version} p={p} onSaved={(n) => profile.setData(n)} />
            </>
          ) : null
        }
      </Loaded>
      <Link
        className="card row between"
        href="/app/organization/notifications"
        data-testid="ns-open"
      >
        <span>
          <strong>{t('Who gets notifications')}</strong>
          <span className="muted small"> {t('Admins, employees, app and Telegram')}</span>
        </span>
        <span aria-hidden>›</span>
      </Link>
      {org.organization.type === 'distributor' ? (
        <Link className="card row between" href="/app/organization/telegram" data-testid="tg-open">
          <span>
            <strong>{t('Telegram groups and channels')}</strong>
            <span className="muted small"> {t('Delivery messages and catalog posts')}</span>
          </span>
          <span aria-hidden>›</span>
        </Link>
      ) : null}
      {store || org.organization.type === 'distributor' ? <NearExpiryDays /> : null}
      <MyDocuments />
      <AdminsSection />
      {store ? (
        <>
          <LocationSection />
          <AutoStockInSection />
          <EmployeeAccessSection />
        </>
      ) : null}
    </div>
  );
}
