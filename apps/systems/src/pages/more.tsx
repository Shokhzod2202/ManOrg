import { View } from 'react-native';
import { Btn, C, H2, Icon, List, ListRow, Page, Row, t, Txt } from '@manorg/app-native';
import { menuFor } from '../lib/menu';
import { useOpen } from '../lib/open';
import { useOrg } from '../lib/session';
import type { PageProps } from './props';

/** Everything that is not a tab, grouped as on the website, with Settings at the top. */
export function More({ bottom }: PageProps) {
  const { groups } = menuFor(useOrg());
  const open = useOpen();
  return (
    <Page bottom={bottom} testID="more">
      <Row style={{ justifyContent: 'flex-end' }}>
        <Btn
          small
          kind="ghost"
          icon="gear"
          label={t('Settings')}
          testID="settings-gear"
          onPress={() => open('/app/settings')}
        />
      </Row>
      {groups.map((g) => (
        <View key={g.name ?? 'all'} style={{ gap: 10 }}>
          {g.name ? <H2>{t(g.name)}</H2> : null}
          <List>
            {g.items.map((i, n) => (
              <ListRow key={i.path} first={n === 0} testID="menu-row" onPress={() => open(i.path)}>
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 12,
                    backgroundColor: C.mainSoft,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name={i.icon} color={C.mainDeep} />
                </View>
                <Txt w={700} style={{ flex: 1 }}>
                  {t(i.label)}
                </Txt>
                <Icon name="right" size={20} color={C.muted} />
              </ListRow>
            ))}
          </List>
        </View>
      ))}
    </Page>
  );
}
