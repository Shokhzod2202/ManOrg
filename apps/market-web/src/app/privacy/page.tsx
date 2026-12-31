'use client';
import { SiteBrand } from '../../components/top-bar';
import { LanguagePicker, useLocale } from '../../lib/i18n';
import { PRIVACY, PRIVACY_DATE } from '../../lib/privacy-text';

/** Where people ask about their data; set when the site is built. */
const CONTACT = process.env.NEXT_PUBLIC_PRIVACY_CONTACT ?? '';

/** Public, without signing in: the app stores and the phone app's Settings link here. */
export default function Privacy() {
  const locale = useLocale();
  const p = PRIVACY[locale];
  return (
    <main className="privacy stack" lang={locale} data-testid="privacy">
      <div className="row between">
        <SiteBrand />
        <LanguagePicker />
      </div>
      <h1>{p.title}</h1>
      <p>{p.intro}</p>
      {p.sections.map((s) => (
        <section key={s.title} className="card">
          <h2>{s.title}</h2>
          <ul>
            {s.points.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </section>
      ))}
      <p className="muted small">{p.updated.replace('{date}', PRIVACY_DATE)}</p>
      {CONTACT ? <p className="small">{p.contact.replace('{contact}', CONTACT)}</p> : null}
      <a className="small" href="https://haydar.store/client/privacy">
        {p.haypay}
      </a>
    </main>
  );
}
