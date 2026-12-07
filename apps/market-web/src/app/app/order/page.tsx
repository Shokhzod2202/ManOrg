'use client';
import { Suspense } from 'react';
import { OrderForm } from '../../../components/order-form';

export default function OrderPage() {
  return (
    <Suspense>
      <OrderForm />
    </Suspense>
  );
}
