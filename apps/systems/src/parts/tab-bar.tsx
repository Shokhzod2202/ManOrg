import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, Icon, TAB, tabLabel, Txt } from '@manorg/app-native';
import { look } from '../lib/looks';
import { menuFor } from '../lib/menu';
import { useOrg } from '../lib/session';

/** Space a tab's page leaves at its end, so nothing hides under the bar. */
export function useTabSpace(): number {
  const inset = useSafeAreaInsets();
  const { floats, height } = look().bars;
  return height + (floats ? TAB.float : 0) + inset.bottom + 18;
}

/**
 * The websites' tab bar: the organization's own five places, the look's colours, and Scan as the
 * raised round button. A 66 px pill 10 px above the edge; Classic sits along the edge.
 */
export function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const inset = useSafeAreaInsets();
  const { tabs } = menuFor(useOrg());
  const { floats, height, scanRadius } = look().bars;
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: floats ? 12 : 0,
        right: floats ? 12 : 0,
        bottom: floats ? inset.bottom + TAB.float : 0,
        alignItems: 'center',
      }}
    >
      <View
        accessibilityRole="tablist"
        style={[
          { width: '100%', backgroundColor: C.bar, flexDirection: 'row' },
          floats
            ? {
                maxWidth: 520,
                height,
                paddingHorizontal: TAB.pad,
                borderRadius: TAB.radius,
                borderWidth: C.dark ? 1 : 0,
                borderColor: C.line,
                boxShadow: '0px 8px 24px -12px rgba(16,24,40,.35)',
              }
            : {
                height: height + inset.bottom,
                paddingBottom: inset.bottom,
                borderTopWidth: 1,
                borderTopColor: C.line,
              },
        ]}
      >
        {state.routes.map((r, i) => {
          const tab = tabs[i];
          if (!tab) return null;
          const on = state.index === i;
          const scan = tab.icon === 'scan';
          const ink = on ? C.onBar : C.muted;
          return (
            <Pressable
              key={r.key}
              testID={`tab-${i}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={tabLabel(tab.label)}
              onPress={() => {
                const e = emitter.emit({
                  type: 'tabPress',
                  target: r.key,
                  canPreventDefault: true,
                });
                if (!on && !e.defaultPrevented) navigateToTab(r.key);
              }}
              style={({ pressed }) => [
                { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
                pressed && { opacity: 0.6 },
              ]}
            >
              {scan ? (
                <View
                  style={{
                    width: 46,
                    height: floats ? 46 : 34,
                    marginTop: floats ? -18 : 0,
                    borderRadius: scanRadius,
                    backgroundColor: C.main,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name="scan" size={24} color={C.onMain} />
                </View>
              ) : (
                <Icon name={tab.icon} size={24} color={ink} />
              )}
              <Txt
                size={11}
                w={600}
                color={ink}
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1}
                style={{ lineHeight: 14 }}
              >
                {tabLabel(tab.label)}
              </Txt>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
