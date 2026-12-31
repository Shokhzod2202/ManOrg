import { useState } from 'react';
import { Platform, View } from 'react-native';
import DateTimePicker from '@expo/ui/community/datetime-picker';
import { Btn, C, Field, getLocale, H2, IconBtn, Sheet, t } from '@manorg/app-native';
import { parseTime, timeFromPicker, timeToPicker, timeTyped } from '../lib/date-text';

/** A time typed with numbers, or picked on the phone's own clock. Always 24 hours, as 18:05. */
export function TimeField({
  label,
  value,
  onChange,
  testID,
}: {
  label: string;
  /** HH:MM, or '' while it is not a whole time. */
  value: string;
  onChange: (v: string) => void;
  testID?: string;
}) {
  const [text, setText] = useState(value);
  const [picking, setPicking] = useState(false);
  // Changed from outside, e.g. another day was chosen.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if ((parseTime(text) ?? '') !== value) setText(value);
  }
  const put = (next: string) => {
    setText(next);
    const time = parseTime(next) ?? '';
    setSeen(time);
    onChange(time);
  };
  const picker = (
    <DateTimePicker
      value={timeToPicker(parseTime(text) ?? '09:00')}
      mode="time"
      is24Hour
      display={Platform.OS === 'ios' ? 'spinner' : 'default'}
      presentation="dialog"
      accentColor={C.main}
      locale={getLocale()}
      positiveButton={{ label: t('OK') }}
      negativeButton={{ label: t('Cancel') }}
      onValueChange={(_e, d) => {
        put(timeFromPicker(d));
        if (Platform.OS !== 'ios') setPicking(false);
      }}
      onDismiss={() => setPicking(false)}
    />
  );
  const wrong = text.length === 5 && !parseTime(text);
  return (
    <View style={{ flex: 1 }}>
      <Field
        label={label}
        value={text}
        onChangeText={(v) => put(timeTyped(v, text))}
        placeholder="09:00"
        keyboardType="number-pad"
        maxLength={5}
        error={wrong ? t('Type the time like 18:05.') : undefined}
        testID={testID}
        style={{ paddingRight: 48 }}
      />
      {/* From the bottom, as a long label takes two lines; an error stands under the field. */}
      <View style={{ position: 'absolute', right: 4, ...(wrong ? { top: 28 } : { bottom: 2 }) }}>
        <IconBtn
          name="clock"
          label={t('Pick {what} on a clock', { what: label })}
          back="transparent"
          color={C.main}
          onPress={() => setPicking(true)}
        />
      </View>
      {Platform.OS === 'android' ? (
        picking ? (
          picker
        ) : null
      ) : (
        <Sheet open={picking} onClose={() => setPicking(false)}>
          <H2>{label}</H2>
          {picker}
          <Btn label={t('Done')} onPress={() => setPicking(false)} />
        </Sheet>
      )}
    </View>
  );
}
