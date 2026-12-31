import { Field, t } from '@manorg/app-native';

/** The name the bank shows on the transfer; opens on the one used last and says so. */
export function SenderName({
  value,
  onChange,
  remembered,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  remembered: string;
  disabled?: boolean;
}) {
  return (
    <Field
      label={t('Name on your transfer')}
      value={value}
      maxLength={60}
      autoComplete="name"
      autoCorrect={false}
      placeholder={t('e.g. KIM MINJUN')}
      editable={!disabled}
      onChangeText={onChange}
      testID="sender-name"
      hint={
        remembered && value === remembered
          ? t('From your last transfer. Change it if your bank shows another name.')
          : t('As your bank shows it to the store. We remember it for next time.')
      }
    />
  );
}
