import { useEffect, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import {
  Btn,
  C,
  count,
  H2,
  Icon,
  LinkBtn,
  ListRow,
  Muted,
  Sheet,
  t,
  Txt,
  when,
} from '@manorg/app-native';
import { drop, useWaiting, workRefused } from '../lib/outbox';

/** "Waiting to send": what was done without a signal, on every tab until it is sent. */
export function WaitingNote() {
  const jobs = useWaiting();
  const [open, setOpen] = useState(false);
  if (!jobs.length) return null;
  return (
    <>
      <Pressable
        testID="waiting-to-send"
        accessibilityRole="button"
        onPress={() => setOpen(true)}
        style={{
          marginHorizontal: 14,
          marginBottom: 6,
          minHeight: 44,
          paddingHorizontal: 14,
          borderRadius: 14,
          backgroundColor: C.goldSoft,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <Txt size={14} w={700} color={C.goldInk} style={{ flex: 1 }}>
          {t('Waiting to send')}: {count(jobs.length, 'item')}
        </Txt>
        <Icon name="right" size={18} color={C.goldInk} />
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} testID="waiting-sheet">
        <H2>{t('Waiting to send')}</H2>
        <Muted>{t('These are sent by themselves, once each, when the signal is back.')}</Muted>
        {jobs.map((j, i) => (
          <ListRow key={j.id} first={i === 0}>
            <View style={{ flex: 1 }}>
              <Txt w={700}>{j.body.title}</Txt>
              <Muted>{when(new Date(j.createdAt).toISOString())}</Muted>
            </View>
            <LinkBtn
              label={t('Remove')}
              color={C.red}
              onPress={() =>
                Alert.alert(
                  t('Remove “{title}”?', { title: j.body.title }),
                  t('It was not sent.'),
                  [
                    { text: t('Cancel'), style: 'cancel' },
                    { text: t('Remove'), style: 'destructive', onPress: () => void drop(j) },
                  ],
                )
              }
            />
          </ListRow>
        ))}
        <Btn kind="ghost" label={t('Close')} onPress={() => setOpen(false)} />
      </Sheet>
    </>
  );
}

/** Mounted once: says why something that waited was not accepted. */
export function WaitingAnswers() {
  useEffect(
    () =>
      workRefused.on(({ work, reason }) =>
        Alert.alert(t('Not saved: {title}', { title: work.title }), reason),
      ),
    [],
  );
  return null;
}
