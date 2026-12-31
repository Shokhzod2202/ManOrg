import { Pressable, TextInput, View } from 'react-native';
import { C, face, t, Txt } from '@manorg/app-native';

const SIDE = 46;

function Side({
  sign,
  label,
  strong,
  onPress,
  testID,
}: {
  sign: string;
  label: string;
  strong?: boolean;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width: SIDE,
        height: SIDE,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: strong ? C.main : C.mainSoft,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Txt size={20} w={700} color={strong ? C.onMain : C.main}>
        {sign}
      </Txt>
    </Pressable>
  );
}

/**
 * A quantity from 0 up, stepped or typed. With a guess it shows the usual amount in grey instead:
 * ✓ makes it real, ✕ sets 0, typing replaces it. A guess is never part of an order by itself.
 */
export function Stepper({
  name,
  value,
  guess,
  label,
  onType,
  onStep,
  onYes,
  onNo,
  testID,
}: {
  name: string;
  value: number;
  guess?: number;
  label: string;
  onType: (n: number) => void;
  onStep: (dir: 1 | -1) => void;
  onYes?: () => void;
  onNo?: () => void;
  testID?: string;
}) {
  const guessed = guess !== undefined;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} testID={testID}>
      {guessed ? (
        <Side sign="✕" label={t('Skip {name}', { name })} onPress={() => onNo?.()} />
      ) : (
        <Side sign="−" label={t('Less {names}', { names: name })} onPress={() => onStep(-1)} />
      )}
      <TextInput
        testID="qty"
        accessibilityLabel={guessed ? t('Usual quantity of {name}', { name }) : label}
        value={value ? String(value) : ''}
        placeholder={guessed ? String(guess) : '0'}
        placeholderTextColor={C.muted}
        onChangeText={(v) => onType(Number(v.replace(/\D/g, '').slice(0, 6)) || 0)}
        selectTextOnFocus
        keyboardType="number-pad"
        maxFontSizeMultiplier={1.2}
        style={[
          face(800),
          {
            width: 58,
            height: SIDE,
            padding: 0,
            textAlign: 'center',
            fontSize: 17,
            borderRadius: 14,
            borderWidth: value ? 1.5 : 1,
            borderColor: value ? C.main : C.fieldLine,
            backgroundColor: C.card,
            color: C.ink,
          },
        ]}
      />
      {guessed ? (
        <Side
          strong
          sign="✓"
          label={t('Use the usual for {name}', { name })}
          onPress={() => onYes?.()}
          testID="guess-yes"
        />
      ) : (
        <Side
          strong
          sign="+"
          label={t('More {names}', { names: name })}
          onPress={() => onStep(1)}
          testID="qty-more"
        />
      )}
    </View>
  );
}
