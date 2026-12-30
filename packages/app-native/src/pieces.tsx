import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { good } from './feedback';
import { type Locale, LOCALES, t, useLocale } from './i18n';
import { Btn, Muted, Row, Txt } from './kit';
import { C } from './theme';

export function Thumb({ url, size = 52 }: { url?: string | null; size?: number }) {
  return (
    <Image
      source={url ? { uri: url } : null}
      style={{ width: size, height: size, borderRadius: 12, backgroundColor: C.greySoft }}
      contentFit="cover"
      transition={120}
    />
  );
}

/** Something to paste in the bank app. The tick answers the tap. */
export function CopyRow({
  top,
  text,
  copy,
  sub,
  testID,
}: {
  /** The bank's name, on its own line above the number. */
  top?: string | null;
  text: string;
  copy: string;
  sub?: string | null;
  testID?: string;
}) {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const button = (
    <Btn
      small
      kind={done ? 'primary' : 'ghost'}
      icon={done ? 'check' : 'copy'}
      label={done ? t('Copied') : t('Copy')}
      testID={testID}
      onPress={() => {
        void Clipboard.setStringAsync(copy).then(() => {
          good();
          setDone(true);
          timer.current = setTimeout(() => setDone(false), 1800);
        });
      }}
    />
  );
  return (
    <View style={{ backgroundColor: C.mainSoft, borderRadius: 14, padding: 12, gap: 6 }}>
      <Row between>
        <View style={{ flex: 1 }}>
          <Txt w={top ? 700 : 800} size={16}>
            {top || text}
          </Txt>
          {sub ? <Muted>{sub}</Muted> : null}
        </View>
        {button}
      </Row>
      {/* The whole width, so an account number stays on one line to compare with the bank app. */}
      {top ? (
        <Txt w={800} size={18} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
          {text}
        </Txt>
      ) : null}
    </View>
  );
}

/** The four languages, each in its own words. */
export function Languages({ onPick }: { onPick: (l: Locale) => void }) {
  const locale = useLocale();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t('Language')} testID="language">
      <Row wrap>
        {LOCALES.map((l) => {
          const on = l.id === locale;
          return (
            <Pressable
              key={l.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => onPick(l.id)}
              testID={`lang-${l.id}`}
              style={{
                minHeight: 44,
                paddingHorizontal: 14,
                borderRadius: 22,
                justifyContent: 'center',
                backgroundColor: on ? C.main : C.card,
                borderWidth: 1,
                borderColor: on ? C.main : C.line,
              }}
            >
              <Txt w={700} size={14} color={on ? C.onMain : C.ink}>
                {l.label}
              </Txt>
            </Pressable>
          );
        })}
      </Row>
    </View>
  );
}
