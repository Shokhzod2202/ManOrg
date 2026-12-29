import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { mark } from '../shared';
import { tabLabel } from '../lib/i18n';
import { useSession } from '../lib/session';
import { useUnread } from '../lib/unread';
import { Icon, type IconName } from '../ui/icon';
import { Badge, Txt } from '../ui/kit';
import { C, TAB } from '../ui/theme';
import { askToSignIn } from './guest';

const TABS: Record<string, { label: string; icon: IconName; account?: boolean }> = {
  stores: { label: mark('Map'), icon: 'map' },
  coupons: { label: mark('Coupons'), icon: 'tag', account: true },
  scan: { label: mark('Scan'), icon: 'scan' },
  purchases: { label: mark('Transfers'), icon: 'receipt', account: true },
  settings: { label: mark('Settings'), icon: 'gear' },
};

/** Space a tab's page leaves at its end, so nothing hides under the floating bar. */
export function useTabSpace(): number {
  const inset = useSafeAreaInsets();
  return TAB.body + TAB.float + inset.bottom + 18;
}

export function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const inset = useSafeAreaInsets();
  const { guest } = useSession();
  const unread = useUnread();
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 12,
        right: 12,
        bottom: inset.bottom + TAB.float,
        alignItems: 'center',
      }}
    >
      <View
        accessibilityRole="tablist"
        style={{
          width: '100%',
          maxWidth: 520,
          height: TAB.body,
          padding: TAB.pad,
          borderRadius: TAB.radius,
          backgroundColor: C.bar,
          flexDirection: 'row',
        }}
      >
        {state.routes.map((r, i) => {
          const tab = TABS[r.name];
          if (!tab) return null;
          const on = state.index === i;
          const locked = guest && tab.account;
          const scan = r.name === 'scan';
          const ink = on ? C.white : locked ? '#7d8797' : '#c4ccd8';
          return (
            <Pressable
              key={r.key}
              testID={`tab-${r.name}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={tabLabel(tab.label)}
              onPress={() => {
                if (locked) return askToSignIn.fire();
                const e = emitter.emit({
                  type: 'tabPress',
                  target: r.key,
                  canPreventDefault: true,
                });
                if (!on && !e.defaultPrevented) navigateToTab(r.key);
              }}
              style={({ pressed }) => [
                {
                  flex: 1,
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 2,
                  borderRadius: TAB.radius - TAB.pad,
                },
                on && !scan && { backgroundColor: 'rgba(255,255,255,.12)' },
                pressed && { opacity: 0.7 },
              ]}
            >
              {scan ? (
                <View
                  style={{
                    width: 46,
                    height: 34,
                    borderRadius: 17,
                    backgroundColor: C.gold,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name="scan" size={24} color={C.ink} />
                </View>
              ) : (
                <View>
                  <Icon name={tab.icon} size={24} color={ink} />
                  {r.name === 'stores' && unread.total > 0 ? (
                    <View style={{ position: 'absolute', top: -4, right: -8 }}>
                      <Badge n={unread.total} />
                    </View>
                  ) : null}
                </View>
              )}
              <Txt
                size={11}
                w={700}
                color={scan ? C.white : ink}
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
