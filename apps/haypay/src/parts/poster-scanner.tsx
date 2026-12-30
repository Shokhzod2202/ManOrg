import { Btn, Muted, Scanner, t } from '@manorg/app-native';
import { useState } from 'react';

export function PosterScanner({ onCode }: { onCode: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <Btn icon="scan" label={t('Scan the store’s QR poster')} onPress={() => setOpen(true)} />
    );
  return (
    <>
      <Scanner qrOnly onCode={(c) => onCode(c)} />
      <Muted center>
        {t('Stores that use Haydar have a QR poster at the door, or send you a link.')}
      </Muted>
    </>
  );
}
