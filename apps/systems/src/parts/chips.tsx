import { Pressable } from 'react-native';
import { C, Row, Txt } from '@manorg/app-native';

/** Small choices side by side that wrap onto more lines; several can be on. */
export function Chips({
  items,
  on,
  onPress,
}: {
  items: { id: string; label: string; testID?: string }[];
  on: string[];
  onPress: (id: string) => void;
}) {
  return (
    <Row wrap>
      {items.map((i) => {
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
      })}
    </Row>
  );
}
