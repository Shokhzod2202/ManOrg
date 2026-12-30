'use client';
import { Shelves } from '../../../components/shelves';
import { useSession } from '../../../lib/session';

export default function ShelvesPage() {
  const { org } = useSession();
  return org?.organization.type === 'contractor' ? <Shelves /> : null;
}
