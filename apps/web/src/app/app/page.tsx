'use client';

import { AdminToday } from '../../components/home/admin-today';
import { EmployeeHome } from '../../components/home/employee-home';
import { TelegramPrompt } from '../../components/telegram-prompt';
import { useSession } from '../../lib/session';

export default function Home() {
  const { actor } = useSession();
  // Decided 2026-11-30: every admin opens on Today; a contractor's orders are on Orders.
  // Decided 2026-12-11 (owner): offer to connect Telegram on Today when it is not connected.
  return (
    <>
      <TelegramPrompt />
      {actor === 'org_admin' || actor === 'contractor_admin' ? <AdminToday /> : <EmployeeHome />}
    </>
  );
}
