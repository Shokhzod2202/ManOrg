import { type ReactElement, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addFile, api, ChatThread, pickPicture, t } from '@manorg/app-native';
import { Viewer } from '../pictures';

/** A photo for a message, uploaded before the message is sent. */
async function chatPhoto() {
  const picked = await pickPicture('photo');
  if (!picked) return null;
  return api.post<{ imageKey: string; imageUrl: string }>(
    '/market/chat-images',
    addFile(new FormData(), 'file', picked),
  );
}

/** The chat between a store and one supplier, words and photos, the same from both sides. */
export function PartnerChat({
  partnerId,
  name,
  head,
  onRead,
}: {
  partnerId: string;
  name: string;
  head?: ReactElement;
  onRead?: () => void;
}) {
  const inset = useSafeAreaInsets();
  const [photo, setPhoto] = useState<string | null>(null);
  return (
    <>
      <ChatThread
        url={`/market/partners/${partnerId}/messages`}
        every={15_000}
        maxLength={2000}
        otherName={name}
        empty={t('No messages yet. Ask {name} anything about orders, prices or deliveries.', {
          name,
        })}
        bottom={inset.bottom}
        head={head}
        pickPhoto={chatPhoto}
        onPhoto={setPhoto}
        onRead={onRead}
      />
      {photo ? <Viewer urls={[photo]} name={t('Photo')} onClose={() => setPhoto(null)} /> : null}
    </>
  );
}
