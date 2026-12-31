import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Btn, C, H2, Icon, IconBtn, ListRow, Muted, Sheet, t, Txt } from '@manorg/app-native';
import MARK_WHITE from '../../assets/mark-white.png';
import MARK from '../../assets/mark.png';
import { look } from '../lib/looks';
import { KIND } from '../lib/kinds';
import { useSession } from '../lib/session';
import { useTruckCount } from '../lib/truck';
import { useUnread } from '../lib/unread';

/**
 * The top bar: the logo and the organization (tap to switch), then the bell. A page opened from
 * another has the way back and its name instead.
 */
export function AppBar({
  title,
  onBack,
  bell = true,
}: {
  title?: string;
  onBack?: () => void;
  bell?: boolean;
}) {
  const inset = useSafeAreaInsets();
  const router = useRouter();
  const { org, orgs } = useSession();
  const unread = useUnread();
  const truck = useTruckCount(org);
  const [picking, setPicking] = useState(false);
  const coloured = look().bars.colouredTop;
  const ink = coloured ? C.onMain : C.ink;
  const chip = coloured ? 'rgba(255,255,255,.14)' : C.mainSoft;
  const chipInk = coloured ? C.onMain : C.mainDeep;
  return (
    <View
      testID="app-bar"
      style={{
        paddingTop: inset.top + 6,
        paddingBottom: 8,
        paddingHorizontal: 14,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        backgroundColor: coloured ? C.main : C.paper,
      }}
    >
      <StatusBar style={coloured || C.dark ? 'light' : 'dark'} />
      {title === undefined ? (
        <Pressable
          testID="org-switch"
          accessibilityRole="button"
          accessibilityLabel={
            orgs.length > 1 ? t('Switch organization') : (org?.organization.name ?? 'Haydar')
          }
          onPress={() => setPicking(true)}
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }}
        >
          <Image
            source={coloured || C.dark ? MARK_WHITE : MARK}
            style={{ width: 34, height: 34 }}
            contentFit="contain"
          />
          <View style={{ flexShrink: 1 }}>
            <Txt size={10} w={700} color={coloured ? C.onMain : C.muted} numberOfLines={1}>
              HAYDAR SYSTEMS
            </Txt>
            <Txt size={16} w={700} color={ink} numberOfLines={1}>
              {org?.organization.name ?? ''}
            </Txt>
          </View>
          <Icon name="down" size={20} color={chipInk} />
        </Pressable>
      ) : (
        <>
          <IconBtn
            name="back"
            label={t('Back')}
            testID="bar-back"
            back={chip}
            color={chipInk}
            onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))}
          />
          {/* A long name stays whole on two smaller lines. */}
          <Txt
            size={(title?.length ?? 0) > 14 ? 15 : 18}
            w={700}
            color={ink}
            numberOfLines={2}
            maxFontSizeMultiplier={1.2}
            style={{ flex: 1 }}
          >
            {title}
          </Txt>
        </>
      )}
      {bell && truck !== null ? (
        <IconBtn
          name="truckOpen"
          label={truck ? t('Truck ({n})', { n: truck }) : t('Truck')}
          testID="truck"
          back={chip}
          color={chipInk}
          badge={truck}
          onPress={() => router.push({ pathname: '/page', params: { path: '/app/truck' } })}
        />
      ) : null}
      {bell ? (
        <IconBtn
          name="bell"
          label={t('Notifications')}
          testID="bell"
          back={chip}
          color={chipInk}
          badge={unread}
          onPress={() => router.push('/notifications')}
        />
      ) : null}
      <OrgSheet open={picking} onClose={() => setPicking(false)} />
    </View>
  );
}

function OrgSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { org, orgs, chooseOrg } = useSession();
  const router = useRouter();
  return (
    <Sheet open={open} onClose={onClose} testID="org-sheet">
      <H2>{t('Your organizations')}</H2>
      {orgs.map((m, i) => {
        const on = m.organization.id === org?.organization.id;
        return (
          <ListRow
            key={m.organization.id}
            first={i === 0}
            testID="org-row"
            onPress={() => {
              onClose();
              if (on) return;
              router.dismissTo('/first');
              chooseOrg(m.organization.id);
            }}
          >
            <View style={{ flex: 1 }}>
              <Txt w={700}>{m.organization.name}</Txt>
              <Muted>{t(KIND[m.organization.type])}</Muted>
            </View>
            {on ? <Icon name="check" color={C.main} /> : null}
          </ListRow>
        );
      })}
      <Btn
        kind="ghost"
        icon="plus"
        label={t('Create or join an organization')}
        testID="org-add"
        onPress={() => {
          onClose();
          router.push('/start');
        }}
      />
      <Btn kind="ghost" label={t('Close')} onPress={onClose} />
    </Sheet>
  );
}
