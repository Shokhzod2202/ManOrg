import { useState } from 'react';
import { View } from 'react-native';
import { api, Btn, ErrorNote, Field, H2, Muted, t, useAction } from '@manorg/app-native';
import type { Schemas } from '@manorg/contracts';

/**
 * Work nobody asked for: what was done, then its photo. Closing the camera without one leaves the
 * task under To do, for its photo or to be removed.
 */
export function VoluntaryTask({
  onClose,
  onMade,
}: {
  onClose: () => void;
  onMade: (task: Schemas['Task']) => void;
}) {
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const act = useAction();
  const make = () =>
    act.run(async () =>
      onMade(
        await api.post<Schemas['Task']>('/tasks/voluntary', {
          title: title.trim(),
          description: details.trim() || undefined,
        }),
      ),
    );
  return (
    <View style={{ gap: 14 }}>
      <H2>{t('Add voluntary task')}</H2>
      <Muted>{t('Did something nobody asked for? Log it with a photo; your admin sees it.')}</Muted>
      <Field
        label={t('What did you do?')}
        value={title}
        onChangeText={setTitle}
        maxLength={200}
        placeholder={t('For example: cleaned the flour room')}
        testID="voluntary-title"
      />
      <Field
        label={t('Details (optional)')}
        value={details}
        onChangeText={setDetails}
        maxLength={2000}
        multiline
      />
      <ErrorNote error={act.error} />
      <Btn
        icon="camera"
        label={t('Take photo and log it')}
        busy={act.busy}
        disabled={!title.trim()}
        onPress={() => void make()}
        testID="voluntary-photo"
      />
      <Muted>{t('Use the camera now. Pictures from the gallery are not accepted.')}</Muted>
      <Btn kind="ghost" label={t('Cancel')} onPress={onClose} />
    </View>
  );
}
