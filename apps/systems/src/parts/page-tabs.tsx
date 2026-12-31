import { Pressable, View } from 'react-native';
import { Badge, C, Icon, type IconName, tabLabel, Txt } from '@manorg/app-native';

export type PageTab<T extends string> = [id: T, label: string, icon: IconName];

/** The tabs of one supplier's or store's page: an icon over its name, a badge for what waits. */
export function PageTabs<T extends string>({
  tabs,
  tab,
  onTab,
  badges = {},
}: {
  tabs: PageTab<T>[];
  tab: T;
  onTab: (t: T) => void;
  /** Hidden on the open tab. */
  badges?: Partial<Record<T, number>>;
}) {
  return (
    <View style={{ flexDirection: 'row', gap: 4 }} accessibilityRole="tablist">
      {tabs.map(([k, label, icon]) => {
        const on = k === tab;
        const n = on ? 0 : (badges[k] ?? 0);
        return (
          <Pressable
            key={k}
            testID={`tab-${k}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onTab(k)}
            style={{
              flex: 1,
              minHeight: 52,
              borderRadius: 14,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: on ? C.mainSoft : 'transparent',
            }}
          >
            <View style={{ paddingHorizontal: 12 }}>
              <Icon name={icon} size={20} color={on ? C.main : C.muted} />
              {n ? <Badge n={n} /> : null}
            </View>
            <Txt
              size={11}
              w={on ? 700 : 600}
              color={on ? C.main : C.muted}
              numberOfLines={1}
              maxFontSizeMultiplier={1.1}
            >
              {tabLabel(label)}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}
