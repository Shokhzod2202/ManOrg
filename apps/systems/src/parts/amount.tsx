import { TextInput } from 'react-native';
import { C, face, IconBtn, Row, t } from '@manorg/app-native';

/** An amount that can be typed as well as stepped with − and +. */
export function Amount({
  value,
  onChange,
  max,
  label,
  testID,
}: {
  value: string;
  onChange: (v: string) => void;
  max: number;
  label: string;
  testID?: string;
}) {
  const n = Number(value);
  const valid = /^\d+$/.test(value) && n >= 1 && n <= max;
  const nudge = (d: number) => onChange(String(Math.min(max, Math.max(1, (n || 0) + d))));
  return (
    <Row>
      <IconBtn
        name="minus"
        label={t('Decrease quantity')}
        back={C.mainSoft}
        color={C.main}
        disabled={valid && n <= 1}
        onPress={() => nudge(-1)}
      />
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        value={value}
        onChangeText={(v) => onChange(v.replace(/\D/g, '').slice(0, 6))}
        onBlur={() => valid || onChange(String(Math.min(max, Math.max(1, n || 1))))}
        selectTextOnFocus
        keyboardType="number-pad"
        maxFontSizeMultiplier={1.3}
        style={[
          face(800),
          {
            width: 78,
            height: 48,
            textAlign: 'center',
            fontSize: 18,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: valid ? C.fieldLine : C.red,
            backgroundColor: C.card,
            color: C.ink,
          },
        ]}
      />
      <IconBtn
        name="plus"
        label={t('Increase quantity')}
        back={C.mainSoft}
        color={C.main}
        disabled={valid && n >= max}
        onPress={() => nudge(1)}
      />
    </Row>
  );
}
