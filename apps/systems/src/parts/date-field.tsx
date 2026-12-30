import { useState } from 'react';
import { Platform, View } from 'react-native';
import DateTimePicker from '@expo/ui/community/datetime-picker';
import { Btn, C, Field, getLocale, H2, IconBtn, Sheet, t } from '@manorg/app-native';
import { dateTyped, fromPicker, toPicker } from '../lib/date-text';
import { seoulDate } from '../lib/days';
import { parseDay } from '../shared';

/**
 * A date typed with numbers, or picked on the phone's own calendar. As on the website, typing
 * comes first: the date is printed on the pack in front of the person.
 */
export function DateField({
  label,
  value,
  onChange,
  testID,
}: {
  label: string;
  /** YYYY-MM-DD, or '' for none. */
  value: string;
  onChange: (v: string) => void;
  testID?: string;
}) {
  const [text, setText] = useState(value);
  const [picking, setPicking] = useState(false);
  // Changed from outside, e.g. emptied after a save.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if ((parseDay(text) ?? '') !== value) setText(value);
  }
  const put = (next: string) => {
    setText(next);
    const day = parseDay(next) ?? '';
    setSeen(day);
    onChange(day);
  };
  const bad = text.length >= 10 && !parseDay(text);
  const day = parseDay(text) ?? seoulDate();
  const picker = (
    <DateTimePicker
      value={toPicker(day)}
      mode="date"
      display={Platform.OS === 'ios' ? 'inline' : 'default'}
      presentation="dialog"
      accentColor={C.main}
      locale={getLocale()}
      positiveButton={{ label: t('OK') }}
      negativeButton={{ label: t('Cancel') }}
      onValueChange={(_e, d) => {
        put(fromPicker(d));
        if (Platform.OS !== 'ios') setPicking(false);
      }}
      onDismiss={() => setPicking(false)}
    />
  );
  return (
    <View>
      <Field
        label={label}
        value={text}
        onChangeText={(v) => put(dateTyped(v, text))}
        placeholder={t('YYYY-MM-DD')}
        keyboardType="number-pad"
        maxLength={10}
        error={bad ? t('Type the date like 2026-12-31.') : undefined}
        testID={testID}
        style={{ paddingRight: 52 }}
      />
      <View style={{ position: 'absolute', right: 4, top: 28 }}>
        <IconBtn
          name="cal"
          label={t('Pick {what} on a calendar', { what: label })}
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
