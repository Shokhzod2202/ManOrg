import { mark, type OrgType } from '../shared';

export const KIND: Record<OrgType, string> = {
  contractor: mark('Store'),
  distributor: mark('Distributor'),
  provider: mark('Producer or bakery'),
};
/** What sign-up asks and says, in the website's words. */
export const KINDS: { type: OrgType; blurb: string; nameLabel: string }[] = [
  {
    type: 'contractor',
    blurb: mark('I sell to shoppers and order from suppliers.'),
    nameLabel: mark('Store name'),
  },
  {
    type: 'distributor',
    blurb: mark('I sell wholesale to stores.'),
    nameLabel: mark('Company name'),
  },
  {
    type: 'provider',
    blurb: mark('I make food or bake, and deliver to stores.'),
    nameLabel: mark('Business name'),
  },
];
