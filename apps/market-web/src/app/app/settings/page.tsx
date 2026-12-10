'use client';
import { type FormEvent, useRef, useState } from 'react';
import {
  AccountSection,
  Avatar,
  EmployeeAccessSection,
  LocationSection,
  TelegramSection,
  WhoWorksShiftsSection,
} from '../../../components/settings-sections';
import { LookSection } from '../../../components/look';
import { SmartDefaultsSection } from '../../../components/smart-defaults';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { del, get, patch, post } from '../../../lib/api';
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
  businessNumber: string | null;
  representative: string | null;
  invoiceEmail: string | null;
  logoUrl: string | null;
  version: number;
}

/**
 * Decided 2026-12-10 (owner): the organization's logo. Stores see it round in their Suppliers list
 * and clients see it at the top of the client app.
 */
function LogoPicker({ p, onSaved }: { p: Profile; onSaved: (p: Profile) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const act = useAction();
  return (
    <div className="row wrap" style={{ gap: 14 }} data-testid="logo">
      <Avatar name={p.name} url={p.logoUrl} size={64} />
      <span className="grow stack" style={{ gap: 6 }}>
        <span className="muted small">
          {t('Your logo, shown round to the stores you supply and to your shoppers.')}
        </span>
        <span className="row wrap">
          <input
            ref={file}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            data-testid="logo-file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              const form = new FormData();
              form.append('file', f);
              void act
                .run(() => post<Profile>('/market/profile/logo', form))
                .then((r) => {
                  if (r) onSaved(r);
                });
            }}
          />
          <button
            type="button"
            className="ghost"
            disabled={act.busy}
            onClick={() => file.current?.click()}
          >
            {p.logoUrl ? t('Change logo') : t('Upload logo')}
          </button>
          {p.logoUrl ? (
            <button
              type="button"
              className="ghost"
              disabled={act.busy}
              onClick={() =>
                void act
                  .run(() => del<Profile>('/market/profile/logo'))
                  .then((r) => {
                    if (r) onSaved(r);
                  })
              }
            >
              {t('Remove logo')}
            </button>
          ) : null}
        </span>
        <ErrorNote error={act.error} />
      </span>
    </div>
  );
}

function ProfileForm({ p, onSaved }: { p: Profile; onSaved: (p: Profile) => void }) {
  const { org } = useSession();
  const [f, setF] = useState({
    address: p.address ?? '',
    phone: p.phone ?? '',
    contactEmail: p.contactEmail ?? '',
    description: p.description ?? '',
    directoryListed: p.directoryListed,
    businessNumber: p.businessNumber ?? '',
    representative: p.representative ?? '',
    invoiceEmail: p.invoiceEmail ?? '',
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
          businessNumber: f.businessNumber || null,
          representative: f.representative || null,
          invoiceEmail: f.invoiceEmail || null,
        },
        { ifMatch: p.version },
      ),
    );
    if (r) onSaved(r);
  }
  return (
    <form className="card form" onSubmit={save} data-testid="profile">
      <h3>
        {p.name} · {t(p.typeLabel)}
      </h3>
      <LogoPicker p={p} onSaved={onSaved} />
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
      {/* Decided 2026-12-08 (owner): shown to trading partners under Documents. */}
      <div className="row">
        <label>
          {t('Business registration number')}
          <input
            value={f.businessNumber}
            onChange={(e) => setF({ ...f, businessNumber: e.target.value })}
            placeholder="123-45-67890"
            inputMode="numeric"
          />
        </label>
        <label>
          {t('Representative')}
          <input
            value={f.representative}
            onChange={(e) => setF({ ...f, representative: e.target.value })}
          />
        </label>
        <label>
          {t('Email for tax invoices')}
          <input
            type="email"
            value={f.invoiceEmail}
            onChange={(e) => setF({ ...f, invoiceEmail: e.target.value })}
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
      <SmartDefaultsSection />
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
