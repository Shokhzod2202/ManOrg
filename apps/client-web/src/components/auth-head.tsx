'use client';
import { BASE_PATH } from '../lib/base';
import { LanguagePicker, t } from '../lib/i18n';

/** The logo and the language picker at the top of the sign-in screens. */
export function AuthHead() {
  return (
    <div className="row between">
      <div className="row" style={{ gap: 8 }}>
        <img
          src={`${BASE_PATH}/logo.png`}
          alt=""
          width={36}
          height={36}
          style={{ borderRadius: 10 }}
        />
        <strong>{t('Haydar Store')}</strong>
      </div>
      <LanguagePicker />
    </div>
  );
}
