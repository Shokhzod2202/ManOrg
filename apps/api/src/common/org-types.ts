import { type OrganizationType } from '../generated/prisma/client';

/**
 * Store platform (decided 2026-12-04, docs/STORE-PLATFORM.md): producers (`provider`, the bakery)
 * and wholesale distributors both sell to stores (`contractor`). Code that is about selling, such
 * as recording deliveries or reviewing payments, asks isSeller instead of naming `provider`.
 */
export function isSeller(type: OrganizationType): boolean {
  return type === 'provider' || type === 'distributor';
}

/** Organizations that use the store and distributor app. */
export function isMarket(type: OrganizationType): boolean {
  return type === 'contractor' || type === 'distributor';
}

/** How the store and distributor app names each type. */
export const TYPE_LABEL: Record<OrganizationType, string> = {
  provider: 'Producer',
  contractor: 'Store',
  distributor: 'Distributor',
};
