import { useState } from 'react';
import { View } from 'react-native';
import { api, Btn, C, good, LinkBtn, t, useAction } from '@manorg/app-native';
import { useOpen } from '../../lib/open';
import type { Supplier } from '../../lib/suppliers';
import { ConfirmSheet } from '../confirm-sheet';

/**
 * Stops trading with a supplier, or keeps it as a Manual supplier the store runs itself. Old
 * invoices and payments stay either way; the server refuses while an order is still open.
 */
export function LeaveSupplier({ s }: { s: Supplier }) {
  const go = useOpen();
  const act = useAction();
  const [asking, setAsking] = useState<'manual' | 'disconnect' | null>(null);
  const { id, name } = s.organization;
  const close = () => {
    act.setError(null);
    setAsking(null);
  };
  const toManual = () =>
    act.run(async () => {
      const r = await api.post<{ customSupplierId: string; items: number }>(
        `/market/suppliers/${id}/to-manual`,
        {},
      );
      good();
      setAsking(null);
      go('/app/distributors');
      go(`/app/suppliers/own/${r.customSupplierId}?copied=${r.items}`);
    });
  const disconnect = () =>
    act.run(async () => {
      await api.post(`/market/suppliers/${id}/disconnect`, {});
      good();
      setAsking(null);
      go('/app/distributors');
    });
  return (
    <View style={{ gap: 8, marginTop: 12 }}>
      <Btn
        kind="ghost"
        label={t('Manage this supplier myself')}
        onPress={() => setAsking('manual')}
        testID="supplier-to-manual"
      />
      <View style={{ alignItems: 'center', paddingVertical: 12 }}>
        <LinkBtn
          color={C.red}
          label={t('Disconnect this supplier')}
          onPress={() => setAsking('disconnect')}
          testID="disconnect-supplier"
        />
      </View>
      <ConfirmSheet
        open={asking === 'manual'}
        title={t('Make {name} a Manual supplier?', { name })}
        text={t(
          'Your matched items come along with their prices now, and you edit them yourself. Then this supplier is disconnected.',
        )}
        detail={t(
          'Use this when they stop using Haydar. Old invoices and payments stay under Find suppliers → Disconnected.',
        )}
        ok={t('Make Manual supplier')}
        busy={act.busy}
        error={act.error}
        onCancel={close}
        onConfirm={() => void toManual()}
      />
      <ConfirmSheet
        open={asking === 'disconnect'}
        danger
        title={t('Disconnect {name}?', { name })}
        text={t('It leaves your Suppliers tab and you cannot order from it.')}
        detail={t(
          'Old invoices and payments stay under Find suppliers → Disconnected. You can ask to connect again later.',
        )}
        ok={t('Disconnect')}
        busy={act.busy}
        error={act.error}
        onCancel={close}
        onConfirm={() => void disconnect()}
      />
    </View>
  );
}
