import { createHash } from 'node:crypto';
import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { Tx } from '../database/prisma-client';
import type { Prisma } from '../generated/prisma/client';
import { Errors } from './errors';

/** The optional Idempotency-Key header, 8 to 100 characters. */
export const RequestKey = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  const key = ctx.switchToHttp().getRequest<Request>().header('idempotency-key');
  if (key !== undefined && (key.length < 8 || key.length > 100))
    throw Errors.badRequest(
      'INVALID_IDEMPOTENCY_KEY',
      'Idempotency-Key must be 8 to 100 characters.',
    );
  return key;
});

/** The same JSON whatever order its fields came in. */
function sorted(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sorted);
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.entries(v)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, x]) => [k, sorted(x)]),
    );
  return v;
}

/**
 * Decided 2026-12-29 (owner, native apps plan): a change a phone sends again after a broken
 * connection is done once. The key is saved in the change's own transaction, so a change that
 * failed leaves no key and may be tried again, and two tries at the same moment wait for each
 * other. A key used again for something else is refused, never answered with the wrong result.
 */
export async function once<R>(
  tx: Tx,
  who: { organizationId: string; userId: string },
  request: { key: string | undefined; action: string; body: unknown },
  change: () => Promise<R>,
): Promise<R> {
  const { key, action } = request;
  if (!key) return change();
  const bodyHash = createHash('sha256')
    .update(JSON.stringify(sorted(request.body)))
    .digest('hex');
  const where = { organizationId: who.organizationId, userId: who.userId, key };
  const made = await tx.requestKey.createMany({
    data: [{ ...where, action, bodyHash }],
    skipDuplicates: true,
  });
  if (made.count === 0) {
    const first = await tx.requestKey.findFirstOrThrow({ where });
    if (first.action !== action || first.bodyHash !== bodyHash)
      throw Errors.conflict(
        'IDEMPOTENCY_KEY_REUSED',
        'This key was already used for a different change.',
      );
    return first.response as R;
  }
  const result = await change();
  await tx.requestKey.updateMany({
    where,
    data: { response: JSON.parse(JSON.stringify(result)) as Prisma.InputJsonValue },
  });
  return result;
}
