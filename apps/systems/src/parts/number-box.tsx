import { TextInput } from 'react-native';
import { C, face } from '@manorg/app-native';

/** A whole number typed straight in, for amounts too large to step to. */
export function NumberBox({
  value,
  onChange,
  label,
  placeholder = '0',
  max = 100_000,
  testID,
}: {
  value: number;
  onChange: (n: number) => void;
  /** Read aloud; the name beside the box is what people see. */
  label: string;
  placeholder?: string;
  max?: number;
  testID?: string;
}) {
  return (
    <TextInput
      testID={testID}
      accessibilityLabel={label}
      value={value ? String(value) : ''}
      placeholder={placeholder}
      placeholderTextColor={C.muted}
      onChangeText={(v) =>
        onChange(Math.min(max, Number(v.replace(/\D/g, '').slice(0, String(max).length)) || 0))
      }
      selectTextOnFocus
      keyboardType="number-pad"
      maxFontSizeMultiplier={1.2}
      style={[
        face(800),
        {
          width: max > 100_000 ? 120 : 84,
          height: 48,
          padding: 0,
          textAlign: 'center',
          fontSize: 18,
          borderRadius: 14,
          borderWidth: value ? 1.5 : 1,
          borderColor: value ? C.main : C.fieldLine,
          backgroundColor: C.card,
          color: C.ink,
        },
      ]}
    />
  );
}
