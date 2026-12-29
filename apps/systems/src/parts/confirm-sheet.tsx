import type { ReactNode } from 'react';
import { Btn, ErrorNote, H2, Muted, Sheet, t, Txt } from '@manorg/app-native';

/** Asks once more, in plain words, before something is saved. */
export function ConfirmSheet({
  open,
  title,
  text,
  detail,
  ok,
  danger,
  busy,
  error,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean;
  title: string;
  text: string;
  detail?: string;
  ok?: string;
  danger?: boolean;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  return (
    <Sheet open={open} onClose={() => !busy && onCancel()} testID="confirm">
      <H2>{title}</H2>
      <Txt testID="confirm-text">{text}</Txt>
      {detail ? <Muted>{detail}</Muted> : null}
      {children}
      <ErrorNote error={error ?? null} />
      <Btn
        label={ok ?? t('Confirm')}
        kind={danger ? 'danger' : 'primary'}
        busy={busy}
        onPress={onConfirm}
        testID="confirm-ok"
      />
      <Btn kind="ghost" label={t('Cancel')} disabled={busy} onPress={onCancel} />
    </Sheet>
  );
}
