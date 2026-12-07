'use client';
import { type FormEvent, useState } from 'react';
import {
  AccountSection,
  EmployeeAccessSection,
  LocationSection,
  TelegramSection,
  WhoWorksShiftsSection,
} from '../../../components/settings-sections';
import { LookSection } from '../../../components/look';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { get, patch } from '../../../lib/api';
import { useSession } from '../../../lib/session';
import { useAction, useLoad } from '../../../lib/use-load';
import { t } from '../../../lib/i18n';

interface Profile {
  name: string;
  typeLabel: string;
  address: string | null;
  phone: string | null;
  contactEmail: string | null;
  description: string | null;
  directoryListed: boolean;
  version: number;
}

function ProfileForm({ p, onSaved }: { p: Profile; onSaved: (p: Profile) => void }) {
  const { org } = useSession();
  const [f, setF] = useState({
    address: p.address ?? '',
    phone: p.phone ?? '',
    contactEmail: p.contactEmail ?? '',
    description: p.description ?? '',
    directoryListed: p.directoryListed,
  });
  const act = useAction();
  async function save(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() =>
      patch<Profile>(
        '/market/profile',
        {
          address: f.address || null,
          phone: f.phone || null,
          contactEmail: f.contactEmail || null,
          description: f.description || null,
          directoryListed: f.directoryListed,
        },
        { ifMatch: p.version },
      ),
    );
    if (r) onSaved(r);
  }
  return (
    <form className="card form" onSubmit={save} data-testid="profile">
      <h3>
        {p.name} · {p.typeLabel}
      </h3>
      <div className="row">
        <label>
          {t('Address')}
          <input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
        </label>
        <label>
          {t('Phone')}
          <input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </label>
        <label>
          {t('Contact email')}
          <input
            type="email"
            value={f.contactEmail}
            onChange={(e) => setF({ ...f, contactEmail: e.target.value })}
          />
        </label>
      </div>
      <label>
        {t('About')}
        <textarea
          rows={3}
          value={f.description}
          onChange={(e) => setF({ ...f, description: e.target.value })}
        />
      </label>
      {org?.organization.type === 'distributor' ? (
        <label className="check">
          <input
            type="checkbox"
            checked={f.directoryListed}
            onChange={(e) => setF({ ...f, directoryListed: e.target.checked })}
          />
          {t('List us in the distributor directory so stores can find us')}
        </label>
      ) : null}
      <ErrorNote error={act.error} />
      <div className="row">
        <button disabled={act.busy}>{t('Save')}</button>
      </div>
    </form>
  );
}

/**
 * Decided 2026-12-07 (owner): no plan or advertising cards here; the account and organization
 * sections come from the Bakery app's settings, in the same card layout.
 */
export default function Settings() {
  const { org } = useSession();
  const admin = org?.role === 'admin';
  const profile = useLoad(() => get<Profile>('/market/profile'));

  return (
    <div className="stack">
      <PageHead title={t('Settings')} />
      <AccountSection />
      <LookSection />
      <TelegramSection />
      {admin ? (
        <>
          <h2 className="group-name">{org?.organization.name}</h2>
          <Loaded state={profile}>
            {(p) => <ProfileForm p={p} onSaved={(n) => profile.setData(n)} />}
          </Loaded>
          {org?.organization.type === 'contractor' ? (
            <>
              <LocationSection />
              <EmployeeAccessSection />
              <WhoWorksShiftsSection />
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
