'use client';
import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { get } from '../lib/api';
import { t } from '../lib/i18n';
import { useLoad } from '../lib/use-load';

/**
 * Decided 2026-12-24 (owner): an admin can see every client's phone number and call them. The
 * numbers come from GET /checkout/clients, which only admins may read (checkout.clients.read,
 * checked on the server), so staff never load them and see no Call link.
 */
const Phones = createContext<Map<string, string>>(new Map());

export function ClientPhonesProvider({ admin, children }: { admin: boolean; children: ReactNode }) {
  const state = useLoad(
    () =>
      admin
        ? get<{ clients: { userId: string; phone: string | null }[] }>('/checkout/clients')
        : Promise.resolve(null),
    [admin],
  );
  const phones = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of state.data?.clients ?? []) if (c.phone) map.set(c.userId, c.phone);
    return map;
  }, [state.data]);
  return <Phones.Provider value={phones}>{children}</Phones.Provider>;
}

/** A Korean mobile number as 010-1234-5678. */
export function phoneText(phone: string) {
  const local = phone.replace(/^\+82/, '0').replace(/\D/g, '');
  return /^01\d{9}$/.test(local)
    ? `${local.slice(0, 3)}-${local.slice(3, 7)}-${local.slice(7)}`
    : phone.replace(/^\+82/, '0');
}

/** A tap-to-call link with the client's number, for admins; nothing for staff or no number. */
export function CallClient({
  userId,
  phone,
  button = false,
}: {
  userId?: string;
  /** Pass the number when the screen already has it. */
  phone?: string | null;
  /** A full-width button (client page) instead of a small link. */
  button?: boolean;
}) {
  const phones = useContext(Phones);
  const number = phone ?? (userId ? phones.get(userId) : undefined);
  if (!number) return null;
  return (
    <a
      href={`tel:${number.replace(/[^\d+]/g, '')}`}
      className={button ? 'btn ghost call-client button' : 'call-client small'}
      aria-label={t('Call {phone}', { phone: phoneText(number) })}
      onClick={(e) => e.stopPropagation()}
      data-testid="call-client"
    >
      📞 {button ? t('Call {phone}', { phone: phoneText(number) }) : phoneText(number)}
    </a>
  );
}
