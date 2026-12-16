'use client';
import { BASE_PATH } from '../lib/base';
import { LanguagePicker, t } from '../lib/i18n';

/** The logo and the language picker at the top of the sign-in screens. */
export function AuthHead() {
  return (
    <div className="row between">
      <div className="row" style={{ gap: 8 }}>
        <img className="haypay-lockup" src={`${BASE_PATH}/haypay-lockup.svg`} alt={t('HayPay')} />
      </div>
      <LanguagePicker />
    </div>
  );
}
