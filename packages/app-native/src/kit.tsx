import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  type StyleProp,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  View,
  type ViewStyle,
} from 'react-native';
import { when } from './format';
import { getLocale, t } from './i18n';
import { Icon, type IconName } from './icon';
import { C, FONT, R, themed, TOUCH, type Weight } from './theme';

export const G = 12;

/**
 * The brand font has no Korean or Russian letters. In those languages the phone's own font draws
 * everything, so one line never mixes two fonts and bold stays bold.
 */
export const face = (w: Weight): TextStyle => {
  const l = getLocale();
  return l === 'ko' || l === 'ru' ? { fontWeight: `${w}` } : { fontFamily: FONT[w] };
};

interface TxtProps extends TextProps {
  size?: number;
  w?: Weight;
  color?: string;
  center?: boolean;
}
/** Text in the app's font. It grows with the phone's text size, up to a point the layout holds. */
export function Txt({ size = 15, w = 500, color = C.ink, center, style, ...p }: TxtProps) {
  return (
    <Text
      maxFontSizeMultiplier={1.4}
      {...p}
      style={[
        {
          ...face(w),
          fontSize: size,
          lineHeight: Math.round(size * 1.4),
          color,
        },
        center && { textAlign: 'center' },
        style as TextStyle,
      ]}
    />
  );
}
export const Muted = (p: TxtProps) => <Txt size={13} color={C.muted} {...p} />;
/** A look may have its own heading font; like the brand font it has no Korean or Russian letters. */
const headFace = (): TextStyle | null => {
  const l = getLocale();
  return C.headingFont && l !== 'ko' && l !== 'ru' ? { fontFamily: C.headingFont } : null;
};
export const H1 = ({ style, ...p }: TxtProps) => (
  <Txt size={24} w={800} accessibilityRole="header" {...p} style={[headFace(), style]} />
);
export const H2 = ({ style, ...p }: TxtProps) => (
  <Txt size={18} w={700} accessibilityRole="header" {...p} style={[headFace(), style]} />
);

export function Row({
  children,
  between,
  wrap,
  gap = 8,
  style,
}: {
  children: ReactNode;
  between?: boolean;
  wrap?: boolean;
  gap?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      style={[
        { flexDirection: 'row', alignItems: 'center', gap },
        between && { justifyContent: 'space-between' },
        wrap && { flexWrap: 'wrap' },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Card({
  children,
  style,
  testID,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  return (
    <View testID={testID} style={[st().card, style]}>
      {children}
    </View>
  );
}

type Kind = 'primary' | 'ghost' | 'danger' | 'gold';
export function Btn({
  label,
  onPress,
  kind = 'primary',
  icon,
  disabled,
  busy,
  small,
  style,
  testID,
  a11y,
}: {
  label: string;
  onPress: () => void;
  kind?: Kind;
  icon?: IconName;
  disabled?: boolean;
  busy?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  a11y?: string;
}) {
  const off = disabled || busy;
  const ink = off
    ? kind === 'ghost'
      ? C.muted
      : C.mainDeep
    : kind === 'ghost'
      ? C.main
      : kind === 'gold'
        ? C.black
        : C.onMain;
  const back = {
    primary: off ? C.mainOff : C.main,
    ghost: C.card,
    danger: off ? C.redSoft : C.red,
    gold: off ? C.goldSoft : C.gold,
  }[kind];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      accessibilityState={{ disabled: Boolean(off), busy: Boolean(busy) }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        st().btn,
        small && { minHeight: 40, paddingHorizontal: 14 },
        { backgroundColor: back },
        kind === 'ghost' && { borderWidth: 1, borderColor: C.line },
        pressed && { opacity: 0.75 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={ink} /> : null}
      {icon && !busy ? <Icon name={icon} size={20} color={ink} /> : null}
      <Txt w={700} size={small ? 14 : 16} color={ink} center style={{ flexShrink: 1 }}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** Text that acts. Its touch area is taller than the words. */
export function LinkBtn({
  label,
  onPress,
  disabled,
  testID,
  color = C.main,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
  color?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      hitSlop={12}
      style={({ pressed }) => (pressed || disabled) && { opacity: 0.6 }}
    >
      <Txt w={700} size={14} color={color} style={{ textDecorationLine: 'underline' }}>
        {label}
      </Txt>
    </Pressable>
  );
}

export function IconBtn({
  name,
  label,
  onPress,
  size = 44,
  color = C.ink,
  back = C.card,
  badge,
  testID,
  filled,
  disabled,
}: {
  name: IconName;
  label: string;
  onPress: () => void;
  size?: number;
  color?: string;
  back?: string;
  badge?: number;
  testID?: string;
  filled?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={badge ? `${label}, ${badge}` : label}
      disabled={disabled}
      onPress={onPress}
      hitSlop={size < 44 ? (44 - size) / 2 : 0}
      style={({ pressed }) => [
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: back,
          alignItems: 'center',
          justifyContent: 'center',
        },
        (pressed || disabled) && { opacity: 0.5 },
      ]}
    >
      <Icon filled={filled} name={name} size={Math.round(size / 2)} color={color} />
      {badge ? <Badge n={badge} /> : null}
    </Pressable>
  );
}

export function Badge({ n }: { n: number }) {
  return (
    <View style={st().badge}>
      <Txt size={11} w={800} color={C.black} maxFontSizeMultiplier={1}>
        {n > 99 ? '99+' : n}
      </Txt>
    </View>
  );
}

const pills = themed(() => ({
  ok: [C.okSoft, C.ok],
  warn: [C.goldSoft, C.goldInk],
  bad: [C.redSoft, C.red],
  grey: [C.greySoft, C.muted],
}));
export function Pill({
  kind = 'grey',
  label,
  end,
}: {
  kind?: string;
  label: string;
  /** Under an amount at the right side of a row. */
  end?: boolean;
}) {
  const all = pills();
  const [back, ink] = all[(kind in all ? kind : 'grey') as keyof typeof all] as [string, string];
  return (
    <View
      style={[
        st().pill,
        { backgroundColor: back },
        end ? { alignSelf: 'flex-end' as const } : null,
      ]}
    >
      <Txt size={12} w={700} color={ink}>
        {label}
      </Txt>
    </View>
  );
}

export function Notice({
  kind = 'info',
  children,
  testID,
}: {
  kind?: 'info' | 'ok' | 'error';
  children: ReactNode;
  testID?: string;
}) {
  const [back, ink] =
    kind === 'ok'
      ? [C.okSoft, C.ok]
      : kind === 'error'
        ? [C.redSoft, C.red]
        : [C.goldSoft, C.goldInk];
  return (
    <View
      testID={testID}
      accessibilityLiveRegion="polite"
      style={{ backgroundColor: back, borderRadius: 14, padding: 12, gap: 8 }}
    >
      {typeof children === 'string' ? (
        <Txt size={14} w={600} color={ink}>
          {children}
        </Txt>
      ) : (
        children
      )}
    </View>
  );
}
export const ErrorNote = ({ error }: { error: string | null }) =>
  error ? <Notice kind="error">{error}</Notice> : null;

export function Field({
  label,
  hint,
  error,
  ...p
}: TextInputProps & { label: string; hint?: string; error?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Txt w={600} size={14}>
        {label}
      </Txt>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={C.muted}
        maxFontSizeMultiplier={1.4}
        {...p}
        style={[
          st().field,
          face(500),
          p.multiline && { minHeight: 88, textAlignVertical: 'top' },
          p.editable === false && { backgroundColor: C.greySoft, color: C.muted },
          error ? { borderColor: C.red } : null,
          p.style,
        ]}
      />
      {error ? (
        <Txt size={13} color={C.red}>
          {error}
        </Txt>
      ) : null}
      {hint ? <Muted>{hint}</Muted> : null}
    </View>
  );
}

/** One choice of a few, side by side. */
export function Choice<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { id: T; label: string; disabled?: boolean }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={st().choice}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Pressable
            key={o.id}
            testID={`way-${o.id}`}
            accessibilityRole="radio"
            accessibilityState={{ checked: on, disabled: o.disabled }}
            disabled={o.disabled}
            onPress={() => onChange(o.id)}
            style={[st().choiceItem, on && { backgroundColor: C.main }]}
          >
            <Txt
              w={700}
              size={14}
              center
              color={on ? C.onMain : o.disabled ? C.muted : C.ink}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {o.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => (
  <View style={{ paddingVertical: 28, paddingHorizontal: 16, gap: 12 }}>
    {typeof children === 'string' ? (
      <Txt color={C.muted} center>
        {children}
      </Txt>
    ) : (
      children
    )}
  </View>
);

export const Spinner = () => (
  <View style={{ padding: 28 }}>
    <ActivityIndicator color={C.main} accessibilityLabel={t('Loading…')} />
  </View>
);

/** Loading, error and empty states in one place, so every screen has all of them. */
export function Loaded<T>({
  state,
  empty,
  isEmpty,
  children,
}: {
  state: {
    data: T | null;
    error: string | null;
    loading: boolean;
    savedAt?: number | null;
    reload: () => Promise<void>;
  };
  empty?: string;
  isEmpty?: (d: T) => boolean;
  children: (d: T) => ReactNode;
}) {
  if (state.error)
    return (
      <Notice kind="error">
        <Txt size={14} w={600} color={C.red}>
          {state.error}
        </Txt>
        <Btn kind="ghost" small label={t('Try again')} onPress={() => void state.reload()} />
      </Notice>
    );
  if (state.data === null) return state.loading ? <Spinner /> : null;
  return (
    <>
      <SavedNote at={state.savedAt} />
      {isEmpty?.(state.data) ? (
        <Empty>{empty ?? t('Nothing here yet.')}</Empty>
      ) : (
        children(state.data)
      )}
    </>
  );
}

/** Says plainly that a screen shows a saved copy, and from when. */
export function SavedNote({ at }: { at?: number | null }) {
  if (!at) return null;
  return (
    <Notice testID="saved-copy">
      {t('No connection. This is what it showed on {when}.', {
        when: when(new Date(at).toISOString()),
      })}
    </Notice>
  );
}

export function Line({
  left,
  right,
  strong,
  muted,
  testID,
}: {
  left: string;
  right: string;
  strong?: boolean;
  muted?: boolean;
  testID?: string;
}) {
  const color = muted ? C.muted : C.ink;
  return (
    <View
      testID={testID}
      style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}
    >
      <Txt color={color} w={strong ? 700 : 500} size={muted ? 13 : 15} style={{ flex: 1 }}>
        {left}
      </Txt>
      <Txt color={color} w={strong ? 800 : 700} size={muted ? 13 : 15}>
        {right}
      </Txt>
    </View>
  );
}

export function ListRow({
  children,
  onPress,
  first,
  testID,
  label,
}: {
  children: ReactNode;
  onPress?: () => void;
  first?: boolean;
  testID?: string;
  label?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={label}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          minHeight: 60,
          paddingHorizontal: 14,
          paddingVertical: 10,
        },
        !first && { borderTopWidth: 1, borderTopColor: C.line },
        pressed && { backgroundColor: C.mainSoft },
      ]}
    >
      {children}
    </Pressable>
  );
}
export const List = ({ children, testID }: { children: ReactNode; testID?: string }) => (
  <View testID={testID} style={[st().card, { padding: 0, gap: 0, overflow: 'hidden' }]}>
    {children}
  </View>
);

/** A scrolling page body with even gaps; `bottom` keeps the last button above the tab bar. */
export function Page({
  children,
  bottom = 24,
  refresh,
  scrollRef,
  testID,
}: {
  children: ReactNode;
  bottom?: number;
  refresh?: React.ComponentProps<typeof ScrollView>['refreshControl'];
  scrollRef?: React.Ref<ScrollViewInstance>;
  testID?: string;
}) {
  return (
    <ScrollView
      ref={scrollRef}
      testID={testID}
      style={{ flex: 1, backgroundColor: C.paper }}
      contentContainerStyle={{
        padding: 14,
        gap: G,
        paddingBottom: bottom,
        width: '100%',
        maxWidth: 640,
        alignSelf: 'center',
      }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      refreshControl={refresh}
    >
      {children}
    </ScrollView>
  );
}

const st = themed(() =>
  StyleSheet.create({
    card: {
      backgroundColor: C.card,
      borderRadius: C.cardRadius ?? R.card,
      borderWidth: C.cardLine === false ? 0 : 1,
      borderColor: C.line,
      padding: 16,
      gap: 10,
    },
    btn: {
      minHeight: TOUCH,
      borderRadius: C.btnRadius ?? R.pill,
      paddingHorizontal: 20,
      paddingVertical: 8,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    badge: {
      position: 'absolute',
      top: -2,
      right: -2,
      minWidth: 20,
      height: 20,
      borderRadius: 10,
      paddingHorizontal: 5,
      backgroundColor: C.gold,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pill: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
    field: {
      minHeight: TOUCH,
      borderRadius: C.fieldRadius ?? R.field,
      borderWidth: 1,
      borderColor: C.fieldLine,
      backgroundColor: C.field,
      paddingHorizontal: 14,
      paddingVertical: 10,

      fontSize: 16,
      color: C.ink,
    },
    choice: {
      flexDirection: 'row',
      backgroundColor: C.mainSoft,
      borderRadius: 16,
      padding: 4,
      gap: 4,
    },
    choiceItem: {
      flex: 1,
      minHeight: 44,
      borderRadius: 13,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 6,
    },
  }),
);
