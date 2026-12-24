'use client';
import { DepositDayView } from '../../../components/deposit-day';
import { PageHead } from '../../../components/ui';
import { t } from '../../../lib/i18n';

/**
 * Decided 2026-12-13 (owner, issue #51): More → Transfer History. The same day view is in
 * Handheld checkout → Payments → Bank SMS (2026-12-24).
 */
export default function TransferHistoryPage() {
  return (
    <div className="stack" data-testid="transfer-history">
      <PageHead
        title={t('Transfer History')}
        sub={t('Every bank deposit your phone forwarded, matched or not.')}
      />
      <DepositDayView />
    </div>
  );
}
