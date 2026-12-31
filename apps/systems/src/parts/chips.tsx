import { Pressable, ScrollView } from 'react-native';
import { C, Row, Txt } from '@manorg/app-native';

/**
 * Small choices side by side; several can be on. They wrap onto more lines, or stay on one line
 * that slides sideways where `slide` is set.
 */
export function Chips({
  items,
  on,
  onPress,
  slide,
}: {
  items: { id: string; label: string; testID?: string }[];
  on: string[];
  onPress: (id: string) => void;
  slide?: boolean;
}) {
  const chips = items.map((i) => {
    const active = on.includes(i.id);
    return (
      <Pressable
        key={i.id}
        testID={i.testID}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        onPress={() => onPress(i.id)}
        style={{
          minHeight: 44,
          paddingHorizontal: 14,
          borderRadius: 22,
          justifyContent: 'center',
          backgroundColor: active ? C.main : C.card,
          borderWidth: 1,
          borderColor: active ? C.main : C.line,
        }}
      >
        <Txt w={700} size={14} color={active ? C.onMain : C.ink}>
          {i.label}
        </Txt>
      </Pressable>
    );
  });
  if (!slide) return <Row wrap>{chips}</Row>;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={{ marginHorizontal: -14, flexGrow: 0 }}
      contentContainerStyle={{ paddingHorizontal: 14, gap: 8 }}
    >
      {chips}
    </ScrollView>
  );
}
