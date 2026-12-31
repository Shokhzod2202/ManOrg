import { useEffect } from 'react';
import { Linking, View } from 'react-native';
import { api, C, Card, LinkBtn, Row, t, Txt, useLoad } from '@manorg/app-native';

interface Announcement {
  id: string;
  kind: 'notice' | 'ad';
  title: string;
  label: string | null;
  body: string;
  linkUrl: string | null;
}
const receipt = (id: string, event: 'seen' | 'clicked' | 'dismissed') =>
  api.post(`/announcements/${id}/receipts`, { event }, { org: null }).catch(() => undefined);

/** Notices from Haydar, and ads only for people who allowed them. */
export function Announcements() {
  const list = useLoad<{ items: Announcement[] }>('/announcements');
  const items = list.data?.items ?? [];
  const ids = items.map((a) => a.id).join(',');
  useEffect(() => {
    for (const id of ids ? ids.split(',') : []) void receipt(id, 'seen');
  }, [ids]);
  return items.map((a) => (
    <Card key={a.id} testID="announcement" style={{ backgroundColor: C.mainSoft, gap: 4 }}>
      <Txt w={700}>{`${a.label ? `${a.label} ` : ''}${a.title}`}</Txt>
      <Txt size={14}>{a.body}</Txt>
      <Row between>
        {a.linkUrl ? (
          <LinkBtn
            label={t('Learn more')}
            onPress={() => {
              void receipt(a.id, 'clicked');
              void Linking.openURL(a.linkUrl!);
            }}
          />
        ) : (
          <View />
        )}
        <LinkBtn
          label={t('Dismiss')}
          onPress={() => void receipt(a.id, 'dismissed').then(list.reload)}
          testID="announcement-dismiss"
        />
      </Row>
    </Card>
  ));
}
