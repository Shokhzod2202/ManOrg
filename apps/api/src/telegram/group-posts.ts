import { type Tx } from '../database/prisma-client';
import { deliveryPost, type DeliveryEvent, type PostDelivery } from './group-text';

/**
 * Decided 2026-12-03: a delivery event becomes one post per connected group or topic of the
 * provider: those for this contractor and those for every contractor. Called inside the
 * delivery's own transaction, in the provider's organization, so a post exists exactly when the
 * change was saved; the telegram-send job sends it.
 */
export async function queueDeliveryPosts(
  tx: Tx,
  event: DeliveryEvent,
  delivery: PostDelivery & { id: string; provider: { id: string }; contractor: { id: string } },
): Promise<number> {
  const links = await tx.telegramChatLink.findMany({
    where: {
      organizationId: delivery.provider.id,
      disconnectedAt: null,
      OR: [{ contractorOrgId: null }, { contractorOrgId: delivery.contractor.id }],
      // Decided 2026-12-10 (owner): each chat chooses which delivery events it gets.
      deliveryEvents: { has: event },
    },
    select: { id: true, locale: true },
  });
  for (const link of links) {
    await tx.telegramChatPost.create({
      data: {
        organizationId: delivery.provider.id,
        linkId: link.id,
        deliveryId: delivery.id,
        event,
        text: deliveryPost(event, delivery, link.locale),
      },
    });
  }
  return links.length;
}
