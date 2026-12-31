import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Btn, C, Field, H2, Icon, List, ListRow, Muted, Sheet, t, Txt } from '@manorg/app-native';
import { matchesSearch } from '../shared';

export interface Pick {
  id: string;
  name: string;
}
const AT_ONCE = 30;

/** Chooses one item from a long list, found by typing part of its name. */
export function PickSheet({
  open,
  title,
  items,
  chosen,
  onPick,
  onClose,
}: {
  open: boolean;
  title: string;
  items: Pick[];
  chosen?: string;
  onPick: (p: Pick) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const found = items.filter((i) => matchesSearch(q, [i.name]));
  const pick = (p: Pick) => {
    setQ('');
    onPick(p);
  };
  return (
    <Sheet open={open} onClose={onClose} testID="pick-item">
      <H2>{title}</H2>
      {items.length > 8 ? (
        <Field
          label={t('Search')}
          value={q}
          onChangeText={setQ}
          autoCorrect={false}
          testID="pick-search"
        />
      ) : null}
      {found.length ? (
        <List>
          {found.slice(0, AT_ONCE).map((i, n) => (
            <ListRow key={i.id} first={n === 0} onPress={() => pick(i)} testID="pick-row">
              <Txt w={600} style={{ flex: 1 }}>
                {i.name}
              </Txt>
              {i.id === chosen ? <Icon name="check" color={C.main} /> : null}
            </ListRow>
          ))}
        </List>
      ) : (
        <Muted>{t('Nothing found.')}</Muted>
      )}
      {found.length > AT_ONCE ? <Muted>{t('Type more letters to see the rest.')}</Muted> : null}
      <Btn kind="ghost" label={t('Cancel')} onPress={onClose} />
    </Sheet>
  );
}

/** A field that opens the list instead of a keyboard. */
export function PickField({
  label,
  value,
  onPress,
  testID,
}: {
  label: string;
  value: string;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Txt w={600} size={14}>
        {label}
      </Txt>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value}`}
        onPress={onPress}
        style={{
          minHeight: 48,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingHorizontal: 14,
          paddingVertical: 8,
          borderRadius: C.fieldRadius ?? 14,
          borderWidth: 1,
          borderColor: C.fieldLine,
          backgroundColor: C.field,
        }}
      >
        <Txt size={16} style={{ flex: 1 }}>
          {value}
        </Txt>
        <Icon name="down" size={18} color={C.muted} />
      </Pressable>
    </View>
  );
}
