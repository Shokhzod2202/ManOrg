import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { Linking } from 'react-native';
import { LinkBtn, useLoad } from '@manorg/app-native';
import { phoneText } from '../shared';

/**
 * Clients' phone numbers, for who runs the store. Only they may read GET /checkout/clients (checked
 * on the server), so other staff never load a number and see no Call link.
 */
const Phones = createContext<Map<string, string>>(new Map());

export function ClientPhones({ runs, children }: { runs: boolean; children: ReactNode }) {
  const list = useLoad<{ clients: { userId: string; phone: string | null }[] }>(
    runs ? '/checkout/clients' : null,
  ).data;
  const phones = useMemo(
    () => new Map((list?.clients ?? []).flatMap((c) => (c.phone ? [[c.userId, c.phone]] : []))),
    [list],
  );
  return <Phones.Provider value={phones}>{children}</Phones.Provider>;
}

/** Calls the client; nothing for staff, or when there is no number. */
export function CallClient({ userId }: { userId?: string }) {
  const phones = useContext(Phones);
  const phone = userId ? phones.get(userId) : undefined;
  if (!phone) return null;
  return (
    <LinkBtn
      testID="call-client"
      label={`📞 ${phoneText(phone)}`}
      onPress={() => void Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`)}
    />
  );
}
