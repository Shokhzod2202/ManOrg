'use client';

import { AdminToday } from '../../components/home/admin-today';
import { EmployeeHome } from '../../components/home/employee-home';
import { useSession } from '../../lib/session';

export default function Home() {
  const { actor } = useSession();
  // Decided 2026-11-30: every admin opens on Today; a contractor's orders are on Orders.
  if (actor === 'org_admin' || actor === 'contractor_admin') return <AdminToday />;
  return <EmployeeHome />;
}
