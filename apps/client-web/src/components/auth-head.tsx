'use client';
import { BASE_PATH } from '../lib/base';
import { LanguagePicker, t } from '../lib/i18n';

/** The logo and the language picker at the top of the sign-in screens. */
export function AuthHead() {
  return (
    <div className="row between">
      <div className="row" style={{ gap: 8 }}>
        {/* Decided 2026-12-10 (owner): the Haydar Stores bag logo on client pages. */}
        <img src={`${BASE_PATH}/store-logo.png`} alt="" width={24} height={40} />
        <strong>{t('Haydar Store')}</strong>
      </div>
      <LanguagePicker />
    </div>
  );
}
