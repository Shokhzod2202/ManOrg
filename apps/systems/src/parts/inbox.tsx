import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  Badge,
  C,
  Icon,
  List,
  ListRow,
  Muted,
  onAwake,
  Row,
  t,
  Txt,
  useLoad,
  when,
} from '@manorg/app-native';
import { type ActionKind, actionPath, ACTIONS } from '../lib/actions';
import { useOpen } from '../lib/open';
import { useOrg } from '../lib/session';

interface Group {
  kind: ActionKind;
  count: number;
  since: string;
  names: string[];
}
interface Last {
  body: string;
  photo?: boolean;
  mine: boolean;
}
interface PartnerChat {
  partnerId: string;
  partnerName: string;
  unread: number;
  last: Last | null;
}
interface ClientChat {
  userId: string;
  clientName: string;
  unread: number;
  last: Last;
}

/** "Actions needed" and the chats, on every organization's Today, as on the websites. */
export function Inbox() {
  const org = useOrg();
  const type = org.organization.type;
  const open = useOpen();
  const [shown, setShown] = useState<'actions' | 'chat' | null>(null);
  const actions = useLoad<{ items: Group[]; total: number }>('/actions');
  // Either list may be closed to this person; then it is simply not shown.
  const partners = useLoad<{ items: PartnerChat[] }>('/market/chats');
  const clients = useLoad<{ items: ClientChat[] }>(
    type === 'contractor' ? '/checkout/chats' : null,
  );
  const { reload } = actions;
  useEffect(() => onAwake(() => void reload()), [reload]);
  const total = actions.data?.total ?? 0;
  const chats = [
    ...(partners.data?.items ?? []).map((c) => ({
      key: c.partnerId,
      name: c.partnerName,
      unread: c.unread,
      last: c.last,
      path: `/app/${type === 'contractor' ? 'distributors' : 'customers'}/${c.partnerId}?tab=chat`,
    })),
    ...(clients.data?.items ?? []).map((c) => ({
      key: c.userId,
      name: c.clientName,
      unread: c.unread,
      last: c.last,
      path: `/app/checkout?tab=messages&client=${c.userId}`,
    })),
  ];
  const unread = chats.reduce((n, c) => n + c.unread, 0);
  // A producer's chats are on its own website's pages, which have no address to open yet.
  const canChat = type !== 'provider' && chats.length > 0;
  const toggle = (p: 'actions' | 'chat') => setShown(shown === p ? null : p);
  return (
    <View style={{ gap: 10 }}>
      <Row gap={10}>
        <Pressable
          testID="actions-needed"
          accessibilityRole="button"
          accessibilityState={{ expanded: shown === 'actions' }}
          onPress={() => toggle('actions')}
          style={({ pressed }) => [
            {
              flex: 1,
              minHeight: 56,
              borderRadius: C.cardRadius,
              paddingHorizontal: 16,
              paddingVertical: 8,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              backgroundColor: total ? C.goldSoft : C.card,
              borderWidth: 1,
              borderColor: total ? C.gold : C.line,
            },
            pressed && { opacity: 0.8 },
          ]}
        >
          <View style={{ flex: 1 }}>
            <Txt w={700} color={total ? C.goldInk : C.ink}>
              {t('Actions needed')}
            </Txt>
            <Muted color={total ? C.goldInk : C.muted}>
              {actions.data
                ? total
                  ? t('{n} waiting for you', { n: total })
                  : t('All clear')
                : actions.error
                  ? '—'
                  : '…'}
            </Muted>
          </View>
          {total ? (
            <Txt size={20} w={800} color={C.goldInk} testID="actions-count">
              {total > 99 ? '99+' : total}
            </Txt>
          ) : actions.data ? (
            <Icon name="check" color={C.ok} />
          ) : null}
        </Pressable>
        {canChat ? (
          <Pressable
            testID="today-chat"
            accessibilityRole="button"
            accessibilityLabel={unread ? t('Chats, {n} unread', { n: unread }) : t('Chats')}
            accessibilityState={{ expanded: shown === 'chat' }}
            onPress={() => toggle('chat')}
            style={{
              width: 56,
              height: 56,
              borderRadius: C.cardRadius,
              backgroundColor: C.card,
              borderWidth: 1,
              borderColor: C.line,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="chat" size={26} color={C.main} />
            {unread ? <Badge n={unread} /> : null}
          </Pressable>
        ) : null}
      </Row>
      {shown === 'actions' ? (
        actions.data?.items.length ? (
          <List testID="actions-panel">
            {actions.data.items.map((g, i) => {
              // A kind this version does not know yet still opens Today's website page.
              const [label, emoji] = ACTIONS[g.kind] ?? [g.kind, '•'];
              return (
                <ListRow
                  key={g.kind}
                  first={i === 0}
                  testID={`action-${g.kind}`}
                  onPress={() => open(actionPath(g.kind, type))}
                >
                  <Txt size={22}>{emoji}</Txt>
                  <View style={{ flex: 1 }}>
                    <Txt w={700}>{t(label)}</Txt>
                    <Muted numberOfLines={1}>
                      {[g.names.join(', '), when(g.since)].filter(Boolean).join(' · ')}
                    </Muted>
                  </View>
                  <Txt w={800}>{g.count}</Txt>
                  <Icon name="right" size={18} color={C.muted} />
                </ListRow>
              );
            })}
          </List>
        ) : (
          <Muted center>{actions.error ?? t('Nothing is waiting for you. All clear.')}</Muted>
        )
      ) : null}
      {shown === 'chat' ? (
        <List testID="chat-panel">
          {chats.map((c, i) => (
            <ListRow key={c.key} first={i === 0} onPress={() => open(c.path)}>
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  backgroundColor: C.mainSoft,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Txt w={700} color={C.mainDeep}>
                  {c.name.slice(0, 1).toUpperCase()}
                </Txt>
              </View>
              <View style={{ flex: 1 }}>
                <Txt w={700} numberOfLines={1}>
                  {c.name}
                </Txt>
                <Muted numberOfLines={1}>
                  {c.last
                    ? `${c.last.mine ? `${t('You')}: ` : ''}${c.last.photo && !c.last.body ? t('Photo') : c.last.body}`
                    : t('Admins · start a chat')}
                </Muted>
              </View>
              {c.unread ? (
                <View style={{ width: 24, height: 20 }}>
                  <Badge n={c.unread} />
                </View>
              ) : null}
            </ListRow>
          ))}
        </List>
      ) : null}
    </View>
  );
}
