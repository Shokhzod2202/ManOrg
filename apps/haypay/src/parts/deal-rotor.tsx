import { C, t, Txt, won } from '@manorg/app-native';
import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, Pressable, View } from 'react-native';
import { COUNT_MS, countingPrice, type Deal, SLIDE_MS, slideAt } from '../shared';

const HEIGHT = 44;

/** The phone is set to move less: products fade in, and prices do not count down. */
function useCalm(): boolean {
  const [calm, setCalm] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setCalm);
    const on = AccessibilityInfo.addEventListener('reduceMotionChanged', setCalm);
    return () => on.remove();
  }, []);
  return calm;
}

/**
 * Owner, 2027-01-01: the greeting and the store's name show first; then the app-only prices take
 * turns with them, one product for 6 seconds at a time. Only while this screen is open.
 */
export function DealRotor({
  deals,
  storeId,
  children,
}: {
  deals: Deal[];
  storeId: string | undefined;
  /** The greeting and the store's name. */
  children: ReactNode;
}) {
  const [step, setStep] = useState(0);
  const calm = useCalm();
  const n = deals.length;
  useFocusEffect(
    useCallback(() => {
      setStep(0);
      if (!n) return;
      const timer = setInterval(() => {
        if (AppState.currentState === 'active') setStep((s) => s + 1);
      }, SLIDE_MS);
      return () => clearInterval(timer);
    }, [n, storeId]),
  );
  const at = slideAt(step, n);
  const before = step > 0 ? slideAt(step - 1, n) : null;
  return (
    <View style={{ flex: 1, height: HEIGHT }}>
      <Slide here={at === null} calm={calm} first>
        {children}
      </Slide>
      {step > 0 && before !== null && before !== at ? (
        <Slide key={step - 1} here={false} calm={calm}>
          <DealLine deal={deals[before]!} storeId={storeId} calm />
        </Slide>
      ) : null}
      {at !== null ? (
        <Slide key={step} here calm={calm}>
          <DealLine deal={deals[at]!} storeId={storeId} calm={calm} />
        </Slide>
      ) : null}
    </View>
  );
}

/** One layer of the bar: rolls in from below, and out over the top. */
function Slide({
  here,
  calm,
  first,
  children,
}: {
  here: boolean;
  calm: boolean;
  /** The greeting, which is there from the start. */
  first?: boolean;
  children: ReactNode;
}) {
  // -1 waits below, 0 is in place, 1 is gone over the top.
  const at = useRef(new Animated.Value(here && !first ? -1 : 0)).current;
  const was = useRef(first ? here : !here);
  useEffect(() => {
    if (was.current === here) return;
    was.current = here;
    if (here) {
      at.setValue(-1);
      const into = calm
        ? Animated.timing(at, { toValue: 0, duration: 250, useNativeDriver: true })
        : Animated.spring(at, { toValue: 0, friction: 8, tension: 70, useNativeDriver: true });
      Animated.sequence([Animated.delay(240), into]).start();
    } else {
      Animated.timing(at, {
        toValue: 1,
        duration: calm ? 200 : 340,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }).start();
    }
  }, [at, here, calm]);
  const move = (from: number, to: number) =>
    at.interpolate({ inputRange: [-1, 0, 1], outputRange: [from, 0, to] });
  const turn = at.interpolate({
    inputRange: [-1, 0, 1],
    outputRange: ['-60deg', '0deg', '55deg'],
  });
  return (
    <Animated.View
      pointerEvents={here ? 'auto' : 'none'}
      accessibilityElementsHidden={!here}
      importantForAccessibility={here ? 'auto' : 'no-hide-descendants'}
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        justifyContent: 'center',
        opacity: at.interpolate({ inputRange: [-1, 0, 1], outputRange: [0, 1, 0] }),
        transform: calm
          ? []
          : [{ perspective: 420 }, { translateY: move(HEIGHT * 0.85, -32) }, { rotateX: turn }],
      }}
    >
      {children}
    </Animated.View>
  );
}

/** Grows from small to its size with a little bounce, after `delay`. */
function Pop({
  delay,
  calm,
  turn,
  style,
  children,
}: {
  delay: number;
  calm: boolean;
  turn?: boolean;
  style?: object;
  children: ReactNode;
}) {
  const size = useRef(new Animated.Value(calm ? 1 : 0)).current;
  useEffect(() => {
    if (calm) return;
    Animated.sequence([
      Animated.delay(delay),
      Animated.spring(size, { toValue: 1, friction: 5, tension: 90, useNativeDriver: true }),
    ]).start();
  }, [size, delay, calm]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: size.interpolate({
            inputRange: [0, 0.4, 1],
            outputRange: [0, 1, 1],
            extrapolate: 'clamp',
          }),
          transform: [
            { scale: size.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) },
            ...(turn
              ? [
                  {
                    rotate: size.interpolate({
                      inputRange: [0, 1],
                      outputRange: ['-16deg', '0deg'],
                    }),
                  },
                ]
              : []),
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** The old price falls to the new one once it was there long enough to read. */
export function useFallingPrice(deal: Deal, calm: boolean): number {
  const [price, setPrice] = useState(calm ? deal.price : deal.was);
  useEffect(() => {
    if (calm) {
      setPrice(deal.price);
      return;
    }
    let frame = 0;
    const from = Date.now() + 700;
    const tick = () => {
      const part = (Date.now() - from) / COUNT_MS;
      setPrice(countingPrice(deal, part));
      if (part < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [deal, calm]);
  return price;
}

function DealLine({
  deal,
  storeId,
  calm,
}: {
  deal: Deal;
  storeId: string | undefined;
  calm: boolean;
}) {
  const router = useRouter();
  const price = useFallingPrice(deal, calm);
  return (
    <Pressable
      testID="bar-deal"
      accessibilityRole="button"
      accessibilityLabel={t('{name} on sale: {price}, was {was}', {
        name: deal.name,
        price: won(deal.price),
        was: won(deal.was),
      })}
      onPress={() => storeId && router.push(`/store/${storeId}/deals`)}
      style={({ pressed }) => ({
        height: HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 9,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Pop delay={340} calm={calm} turn>
        <Image
          source={deal.imageUrl ? { uri: deal.imageUrl } : null}
          style={{
            width: 38,
            height: 38,
            marginBottom: 3,
            borderRadius: 12,
            borderWidth: 1.5,
            borderColor: C.gold,
            backgroundColor: C.greySoft,
          }}
          contentFit="cover"
        />
        <Pop
          delay={650}
          calm={calm}
          style={{ position: 'absolute', left: -2, right: -2, bottom: -2, alignItems: 'center' }}
        >
          <SaleTag size={9} label={t('SALE')} />
        </Pop>
      </Pop>
      <View style={{ flex: 1 }}>
        <Txt size={12.5} w={600} numberOfLines={1}>
          {deal.name}
        </Txt>
        {/* One line: the old price goes first when there is no room. */}
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            columnGap: 6,
            height: 22,
            overflow: 'hidden',
          }}
        >
          <Txt size={16} w={800} color={C.main} testID="bar-deal-price" style={{ lineHeight: 22 }}>
            {won(price)}
          </Txt>
          <Pop delay={1500} calm={calm}>
            <Off percent={deal.percent} />
          </Pop>
          <Txt
            size={12}
            w={600}
            color={C.muted}
            style={{ lineHeight: 22, textDecorationLine: 'line-through' }}
          >
            {won(deal.was)}
          </Txt>
        </View>
      </View>
    </Pressable>
  );
}

export function SaleTag({ label, size }: { label: string; size: number }) {
  return (
    <View
      style={{
        backgroundColor: C.red,
        borderRadius: 99,
        paddingHorizontal: size * 0.7,
        paddingVertical: size * 0.12,
      }}
    >
      <Txt size={size} w={800} color="#fff" numberOfLines={1} style={{ letterSpacing: 0.4 }}>
        {label}
      </Txt>
    </View>
  );
}

function Off({ percent }: { percent: number }) {
  return (
    <View style={{ backgroundColor: C.redSoft, borderRadius: 6, paddingHorizontal: 5 }}>
      <Txt size={11} w={800} color={C.red}>{`−${percent}%`}</Txt>
    </View>
  );
}

/** Rises into place, one card after another. */
export function Rise({ i, style, children }: { i: number; style?: object; children: ReactNode }) {
  const calm = useCalm();
  const up = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.sequence([
      Animated.delay(80 + Math.min(i, 8) * 70),
      Animated.spring(up, { toValue: 1, friction: 8, tension: 60, useNativeDriver: true }),
    ]).start();
  }, [up, i]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: up.interpolate({
            inputRange: [0, 0.7, 1],
            outputRange: [0, 1, 1],
            extrapolate: 'clamp',
          }),
          transform: calm
            ? []
            : [{ translateY: up.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}
