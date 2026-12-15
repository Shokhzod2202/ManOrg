'use client';
import { useState } from 'react';
import { Icon } from './icons';

/**
 * Decided 2026-12-15 (owner): a supplier's own logo in a round cutout, in the Suppliers list and
 * on its page. The server already keeps a small WebP copy of every logo (about avatar size), so
 * the list loads small pictures. Without a logo, or if the picture fails to load, the truck
 * (distributor) or shop (bakery) icon stays.
 */
export function SupplierLogo({
  org,
  size = 40,
}: {
  org: { type: string; logoUrl?: string | null };
  size?: number;
}) {
  const [broken, setBroken] = useState(false);
  if (org.logoUrl && !broken)
    return (
      <img
        src={org.logoUrl}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        className="avatar supplier-logo"
        style={{ width: size, height: size }}
        onError={() => setBroken(true)}
        data-testid="supplier-logo"
      />
    );
  return (
    <span className="ico" style={size !== 40 ? { width: size, height: size } : undefined}>
      <Icon name={org.type === 'distributor' ? 'truck' : 'store'} />
    </span>
  );
}
