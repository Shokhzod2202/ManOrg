import { usePreventRemove } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Btn, C, ErrorNote, good, H2, Icon, Notice, Sheet, t, Txt, won } from '@manorg/app-native';
import type { OrderDraft } from '../../lib/order-draft';

/** Leaving with picked products asks once: on the truck, thrown away, or stay. */
export function useLeaving(draft: OrderDraft) {
  const leave = useRef<(() => void) | null>(null);
  const [asking, setAsking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  usePreventRemove(draft.dirty && !leaving, ({ repeat }) => {
    leave.current = repeat;
    setAsking(true);
  });
  const goOn = () => {
    setAsking(false);
    setLeaving(true);
    // The guard is off after this drawing.
    setTimeout(() => leave.current?.(), 0);
  };
  return { asking, stay: () => setAsking(false), goOn, leaving };
}

export function LeaveSheet({
  draft,
  at,
  n,
  total,
}: {
  draft: OrderDraft;
  at: ReturnType<typeof useLeaving>;
  n: number;
  /** Null when nothing in the order has a price. */
  total: number | null;
}) {
  return (
    <Sheet open={at.asking} onClose={at.stay} testID="leave-order">
      <H2>{t('Save this order?')}</H2>
      <Txt>
        {total === null
          ? t('{n} lines', { n })
          : t('{n} lines · {total}', { n, total: won(total) })}
      </Txt>
      <ErrorNote error={draft.error} />
      <Btn
        icon="truckOpen"
        label={t('Save on truck')}
        busy={draft.busy}
        onPress={() => void draft.save().then((r) => r && at.goOn())}
        testID="save-truck"
      />
      <Btn
        kind="danger"
        label={t('Discard')}
        disabled={draft.busy}
        onPress={() => void draft.clear('discarded').then((ok) => ok && at.goOn())}
        testID="discard-order"
      />
      <Btn kind="ghost" label={t('Keep ordering')} onPress={at.stay} />
    </Sheet>
  );
}

/** What the store usually orders waits in grey; one tap adds it all. */
export function UsualBar({ n, onAll }: { n: number; onAll: () => void }) {
  return (
    <Notice testID="usual-bar">
      <Txt size={14} color={C.goldInk}>
        {t('✨ Grey numbers are what you usually order. ✓ adds one, ✕ skips it.')}
      </Txt>
      <Btn
        small
        style={{ alignSelf: 'flex-start' }}
        label={t('Add all usual ({n})', { n })}
        onPress={() => {
          good();
          onAll();
        }}
        testID="usual-all"
      />
    </Notice>
  );
}

/** The small pill over the list with the total; it opens the review. */
export function ReviewPill({
  n,
  total,
  bottom,
  onPress,
}: {
  n: number;
  total: number;
  bottom: number;
  onPress: () => void;
}) {
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: bottom - 10,
        alignItems: 'center',
      }}
    >
      <Pressable
        testID="review-open"
        accessibilityRole="button"
        accessibilityLabel={t('Review order')}
        onPress={onPress}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          minHeight: 52,
          paddingHorizontal: 16,
          borderRadius: 26,
          backgroundColor: C.main,
          opacity: pressed ? 0.85 : 1,
          elevation: 6,
          shadowColor: '#101828',
          shadowOpacity: 0.25,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 4 },
        })}
      >
        <View
          style={{
            minWidth: 26,
            height: 26,
            borderRadius: 13,
            paddingHorizontal: 6,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: C.onMain,
          }}
        >
          <Txt size={13} w={800} color={C.main}>
            {n}
          </Txt>
        </View>
        <Txt w={800} color={C.onMain}>
          {won(total)}
        </Txt>
        <Txt w={700} color={C.onMain}>
          {t('Review')}
        </Txt>
        <Icon name="right" size={16} color={C.onMain} />
      </Pressable>
    </View>
  );
}
