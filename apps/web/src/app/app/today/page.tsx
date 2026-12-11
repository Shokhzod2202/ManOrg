'use client';

import { AdminToday } from '../../../components/home/admin-today';
import { TelegramPrompt } from '../../../components/telegram-prompt';

/** Decided 2026-11-29: a contractor admin's staff dashboard (a bakery admin's home is this). */
export default function TodayPage() {
  return (
    <>
      <TelegramPrompt />
      <AdminToday />
    </>
  );
}
