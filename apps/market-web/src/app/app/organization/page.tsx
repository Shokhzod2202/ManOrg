'use client';
import {
  AdminsSection,
  NameAndLogoSection,
  type Profile,
  ProfileForm,
} from '../../../components/org-sections';
import {
  EmployeeAccessSection,
  LocationSection,
  WhoWorksShiftsSection,
} from '../../../components/settings-sections';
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
 * access and who works shifts. Personal settings stay in Settings.
 */
export default function OrganizationManagement() {
  const { org } = useSession();
  const profile = useLoad(() => get<Profile>('/market/profile'));
  if (!org) return null;
  const store = org.organization.type === 'contractor';
  return (
    <div className="stack" data-testid="organization">
      <PageHead title={t('Organization management')} />
      <Loaded state={profile}>
        {(p) => (
          <>
            <NameAndLogoSection p={p} onSaved={(n) => profile.setData(n)} />
            <ProfileForm key={p.version} p={p} onSaved={(n) => profile.setData(n)} />
          </>
        )}
      </Loaded>
      <MyDocuments />
      <AdminsSection />
      {store ? (
        <>
          <LocationSection />
          <EmployeeAccessSection />
          <WhoWorksShiftsSection />
        </>
      ) : null}
    </div>
  );
}
