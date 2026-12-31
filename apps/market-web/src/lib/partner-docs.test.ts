import { describe, expect, it } from 'vitest';
import { contactOf, detailsToEdit, detailsToSend, type SharedWithPartner } from './partner-docs';

const details = {
  businessName: 'Example Mart',
  businessNumber: '000-00-00001',
  representative: null,
  address: null,
  phone: '010-0000-0000',
  invoiceEmail: null,
};

describe('business details at a partner', () => {
  it('sends an emptied detail as none, and gives back what was not touched', () => {
    expect(detailsToSend(detailsToEdit(details))).toEqual(details);
    expect(detailsToSend({ ...detailsToEdit(details), phone: '  ' }).phone).toBeNull();
  });

  it('shows the tax invoice mailbox, else the contact one', () => {
    const p = {
      id: 'x',
      name: 'Example Wholesale',
      typeLabel: 'Distributor',
      address: null,
      phone: null,
      contactEmail: 'hello@example.com',
      invoiceEmail: null,
      businessNumber: null,
      representative: null,
    } satisfies SharedWithPartner['partner'];
    expect(contactOf(p).invoiceEmail).toBe('hello@example.com');
    expect(contactOf({ ...p, invoiceEmail: 'tax@example.com' }).invoiceEmail).toBe(
      'tax@example.com',
    );
  });
});
