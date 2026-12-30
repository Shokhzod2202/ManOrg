import { useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  api,
  Btn,
  C,
  ErrorNote,
  Field,
  LinkBtn,
  Muted,
  Row,
  t,
  Txt,
  useAction,
  when,
} from '@manorg/app-native';
import type { Schemas } from '@manorg/contracts';
import { useSession } from '../../lib/session';
import { emojiOf, REACTIONS } from '../../shared';

type Task = Schemas['Task'];

/**
 * Under a done task: everyone who sees it reacts, except the person who did it; anyone comments.
 * The person who did it is told of each.
 */
export function TaskFeedback({ task: given }: { task: Task }) {
  const { me } = useSession();
  // Changed here without reading the list and its photos again.
  const [now, setNow] = useState<Pick<Task, 'reactions' | 'comments'> | null>(null);
  const { reactions, comments } = now ?? given;
  const [text, setText] = useState('');
  const [writing, setWriting] = useState(false);
  const act = useAction();
  const mine = reactions.find((r) => r.person.id === me?.id)?.reaction ?? null;
  const doer = given.completedBy?.id === me?.id;
  const shown = REACTIONS.filter((r) => !doer || reactions.some((x) => x.reaction === r.kind));
  const react = (kind: Schemas['TaskReactionKind']) =>
    act.run(async () =>
      setNow(
        await api.put<Task>(`/tasks/${given.id}/reaction`, {
          reaction: mine === kind ? null : kind,
        }),
      ),
    );
  const send = () =>
    act.run(async () => {
      setNow(await api.post<Task>(`/tasks/${given.id}/comments`, { body: text.trim() }));
      setText('');
      setWriting(false);
    });
  return (
    <View style={{ gap: 10 }} testID="task-feedback">
      {shown.length ? (
        <Row gap={6} wrap>
          {shown.map((r) => {
            const n = reactions.filter((x) => x.reaction === r.kind).length;
            const on = mine === r.kind;
            return (
              <Pressable
                key={r.kind}
                testID={`react-${r.kind}`}
                accessibilityRole="button"
                accessibilityLabel={t(r.label)}
                accessibilityState={{ selected: on, disabled: doer }}
                disabled={doer || act.busy}
                onPress={() => void react(r.kind)}
                style={{
                  flexDirection: 'row',
                  gap: 5,
                  minWidth: 48,
                  minHeight: 44,
                  paddingHorizontal: 11,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 22,
                  borderWidth: 1,
                  borderColor: on ? C.main : C.line,
                  backgroundColor: on ? C.mainSoft : C.card,
                }}
              >
                <Txt size={18}>{r.emoji}</Txt>
                {n ? <Txt w={700}>{n}</Txt> : null}
              </Pressable>
            );
          })}
        </Row>
      ) : null}
      {reactions.length ? (
        <Muted>{reactions.map((x) => `${emojiOf(x.reaction)} ${x.person.name}`).join(' · ')}</Muted>
      ) : null}
      {comments.map((c) => (
        <View
          key={c.id}
          testID="task-comment"
          style={{
            gap: 2,
            padding: 10,
            borderRadius: 14,
            backgroundColor: c.author.id === me?.id ? C.mainSoft : C.greySoft,
          }}
        >
          <Row between>
            <Txt w={700} size={14} style={{ flex: 1 }}>
              {c.author.name}
            </Txt>
            <Muted>{when(c.createdAt)}</Muted>
          </Row>
          <Txt>{c.body}</Txt>
        </View>
      ))}
      <ErrorNote error={act.error} />
      {writing ? (
        <>
          <Field
            label={t('Comment')}
            value={text}
            onChangeText={setText}
            maxLength={1000}
            multiline
            autoFocus
            testID="comment-text"
          />
          <Btn
            small
            label={t('Send')}
            busy={act.busy}
            disabled={!text.trim()}
            onPress={() => void send()}
            testID="comment-send"
          />
        </>
      ) : (
        <LinkBtn label={t('Comment')} onPress={() => setWriting(true)} testID="comment-open" />
      )}
    </View>
  );
}
