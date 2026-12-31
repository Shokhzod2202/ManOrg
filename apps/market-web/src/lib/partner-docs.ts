import { mark } from './mark';

/** Documents and business details two trading partners share, for the website and the app alike. */
export interface BusinessDetails {
  businessName: string;
  businessNumber: string | null;
  representative: string | null;
  address: string | null;
  phone: string | null;
  invoiceEmail: string | null;
}
export interface PartnerDoc {
  id: string;
  kind: 'business_registration' | 'halal_certificate' | 'other';
  title: string;
  validUntil: string | null;
  fileUrl: string;
  fileType: 'pdf' | 'image';
}
export interface DetailChange {
  id: string;
  details: BusinessDetails;
  status: 'pending' | 'accepted' | 'rejected';
  note: string | null;
  createdAt: string;
  decidedAt: string | null;
}
export interface SharedWithPartner {
  role: 'seller' | 'buyer';
  partner: {
    id: string;
    name: string;
    typeLabel: string;
    address: string | null;
    phone: string | null;
    contactEmail: string | null;
    invoiceEmail: string | null;
    businessNumber: string | null;
    representative: string | null;
  };
  documents: PartnerDoc[];
  buyerDetails: BusinessDetails;
  buyerDetailsAccepted: boolean;
  changes: DetailChange[];
}

export const DOC_KINDS: [PartnerDoc['kind'], string][] = [
  ['business_registration', mark('Business registration')],
  ['halal_certificate', mark('Halal certificate')],
  ['other', mark('Other document')],
];

export const DETAIL_FIELDS: [keyof BusinessDetails, string][] = [
  ['businessName', mark('Business name')],
  ['businessNumber', mark('Business registration number')],
  ['representative', mark('Representative')],
  ['address', mark('Address')],
  ['phone', mark('Phone')],
  ['invoiceEmail', mark('Email for tax invoices')],
];

/** The contact lines a store sees of its supplier. */
export const contactOf = (p: SharedWithPartner['partner']): Partial<BusinessDetails> => ({
  businessNumber: p.businessNumber,
  representative: p.representative,
  address: p.address,
  phone: p.phone,
  invoiceEmail: p.invoiceEmail ?? p.contactEmail,
});

/** An emptied detail is sent as none; the name is always needed. */
export const detailsToSend = (f: Record<keyof BusinessDetails, string>): BusinessDetails =>
  Object.fromEntries(
    DETAIL_FIELDS.map(([k]) => [k, k === 'businessName' ? f[k] : f[k].trim() || null]),
  ) as unknown as BusinessDetails;
export const detailsToEdit = (d: BusinessDetails): Record<keyof BusinessDetails, string> => ({
  businessName: d.businessName,
  businessNumber: d.businessNumber ?? '',
  representative: d.representative ?? '',
  address: d.address ?? '',
  phone: d.phone ?? '',
  invoiceEmail: d.invoiceEmail ?? '',
});
