'use client';
import { DeliveryRoute } from '../../../components/delivery-route';
import { useSession } from '../../../lib/session';

export default function RoutePage() {
  const { org } = useSession();
  return org?.organization.type === 'distributor' ? <DeliveryRoute /> : null;
}
