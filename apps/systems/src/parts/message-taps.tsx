import * as Notifications from 'expo-notifications';
import { useCallback, useEffect, useState } from 'react';
import { api, good, t, useLocale } from '@manorg/app-native';
import { noticePath } from '../lib/notices';
import { useOpen } from '../lib/open';
import { answerOf } from '../lib/push-answers';
import { useSession } from '../lib/session';
import type { Notice } from '../shared';
import { ApproveFromMessage, type Asked } from './approve-from-message';

/** Names the buttons in the person's language. The app opens for each: the answer needs it. */
async function nameButtons() {
  const options = { opensAppToForeground: true, isAuthenticationRequired: true };
  await Notifications.setNotificationCategoryAsync('approve', [
    { identifier: 'approve', buttonTitle: t('Approve'), options },
  ]);
  await Notifications.setNotificationCategoryAsync('reply', [
    {
      identifier: 'reply',
      buttonTitle: t('Reply'),
      textInput: { submitButtonTitle: t('Send'), placeholder: t('Write a message') },
      options,
    },
  ]);
}

/**
 * A tapped message opens the page it is about, in its organization. A button under it answers:
 * a reply is sent, an approval is asked once more on the screen.
 */
export function MessageTaps() {
  const open = useOpen();
  const locale = useLocale();
  const { me, orgs } = useSession();
  const last = Notifications.useLastNotificationResponse();
  const [asked, setAsked] = useState<Asked | null>(null);
  useEffect(() => {
    // Without the buttons a message still opens its page.
    void nameButtons().catch(() => undefined);
  }, [locale]);
  const goTo = useCallback(
    (n: Notice) => open(noticePath(n, orgs), n.organizationId),
    [open, orgs],
  );
  useEffect(() => {
    if (!last || !me) return;
    const data = last.notification.request.content.data as Record<string, unknown> | undefined;
    void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
    const id = typeof data?.notificationId === 'string' ? data.notificationId : null;
    const org = typeof data?.organizationId === 'string' ? data.organizationId : null;
    // The arrival reminder is made on the phone and has no notice on the server.
    if (typeof data?.open === 'string') return open(data.open, org);
    void (async () => {
      try {
        const r = await api.get<{ items: Notice[] }>('/notifications', { org: null });
        const n = r.items.find((x) => x.id === id);
        if (!n) return open('/app/notifications', org);
        void api
          .post(`/notifications/${n.id}/read`, undefined, { org: null })
          .catch(() => undefined);
        const answer = org ? answerOf(n, last.actionIdentifier, last.userText) : null;
        if (org && answer?.kind === 'approve') return setAsked({ notice: n, answer, org });
        if (org && answer?.kind === 'reply') {
          await api.post(answer.path, { body: answer.body }, { org });
          good();
        }
        // The chat shows the reply, or that it is not there.
        goTo(n);
      } catch {
        open('/app/notifications', org);
      }
    })();
  }, [last, me, open, goTo]);
  if (!asked) return null;
  return (
    <ApproveFromMessage
      asked={asked}
      onEnd={() => {
        setAsked(null);
        goTo(asked.notice);
      }}
    />
  );
}
