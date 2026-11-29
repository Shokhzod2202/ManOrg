import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { orgPeople, productOrder } from '../common/memberships';
import { type AuthUser, dbContext, orgCan, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { type Prisma } from '../generated/prisma/client';
import { CONTENT_TYPES, newKey, parseKey, sniffImage, sniffVideo } from '../storage/storage-keys';
import { StorageService } from '../storage/storage.service';
import { type RecipeInput } from './recipes.schemas';

export const MAX_RECIPE_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_RECIPE_VIDEO_BYTES = 50 * 1024 * 1024;
const VIDEO_LINK_SECONDS = 6 * 3600;

type Media = { kind: 'photo' | 'video'; key: string };
type Ingredient = RecipeInput['ingredients'][number];
type Step = RecipeInput['steps'][number];
type Timer = { id: string; step: number; label: string; endsAt: string; dismissedAt?: string };
type Snapshot = {
  title: string;
  productId: string;
  batchYield: number | null;
  ingredients: Ingredient[];
  rules: string[];
  steps: Step[];
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Decided 2026-11-30: recipes for products, and cooking from them. Admins write a product's
 * recipe (ingredients for one batch, rules, steps with timers, photos and videos); everyone in
 * the organization reads it and cooks from it, several recipes at once. A cook ("run") copies the
 * recipe when it starts, scaled to the batches, so editing the recipe never changes a cook in
 * progress. Timer times come from the server.
 */
@Injectable()
export class RecipesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  // ---------------------------------------------------------------- media

  async uploadMedia(org: OrgContext, file: Express.Multer.File | undefined) {
    if (!file) throw Errors.validation({ file: ['Attach a photo or a video.'] });
    const image = sniffImage(file.buffer);
    const video = image ? null : sniffVideo(file.buffer);
    if (!image && !video) {
      throw Errors.validation({
        file: ['Use a JPEG, PNG or WebP photo, or an MP4, MOV or WebM video.'],
      });
    }
    if (image && file.size > MAX_RECIPE_PHOTO_BYTES) {
      throw Errors.validation({ file: ['Use a photo of at most 5 MB.'] });
    }
    if (video && file.size > MAX_RECIPE_VIDEO_BYTES) {
      throw Errors.validation({ file: ['Use a video of at most 50 MB.'] });
    }
    const ext = (image ?? video)!;
    const key = newKey(org.organizationId, 'recipe', ext);
    await this.storage.put(key, file.buffer, CONTENT_TYPES[ext]);
    const kind = image ? 'photo' : 'video';
    return { kind, key, url: await this.mediaUrl({ kind, key }) };
  }

  private mediaUrl(m: Media) {
    return this.storage.signedUrl(m.key, m.kind === 'video' ? VIDEO_LINK_SECONDS : undefined);
  }

  private presentMedia(list: Media[]) {
    return Promise.all(list.map(async (m) => ({ ...m, url: await this.mediaUrl(m) })));
  }

  // ---------------------------------------------------------------- recipes

  list(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.recipe.findMany({
        where: { organizationId: org.organizationId, deletedAt: null },
        include: { product: { select: { id: true, name: true, imageUrl: true, deletedAt: true } } },
      });
      const rank = await productOrder(
        tx,
        org.organizationId,
        rows.map((r) => r.productId),
      );
      rows.sort(
        (a, b) =>
          (rank.get(a.productId) ?? 1e9) - (rank.get(b.productId) ?? 1e9) ||
          a.title.localeCompare(b.title),
      );
      return {
        items: await Promise.all(
          rows.map(async (r) => {
            const steps = r.steps as Step[];
            const media = r.media as Media[];
            const cover = media.find((m) => m.kind === 'photo');
            return {
              id: r.id,
              productId: r.productId,
              productName: r.product.name,
              productImageUrl: r.product.imageUrl,
              title: r.title,
              batchYield: r.batchYield,
              steps: steps.length,
              timerSeconds: steps.reduce((n, s) => n + (s.timerSeconds ?? 0), 0),
              videos:
                media.filter((m) => m.kind === 'video').length +
                steps.reduce((n, s) => n + s.media.filter((m) => m.kind === 'video').length, 0),
              coverUrl: cover ? await this.mediaUrl(cover) : null,
              updatedAt: r.updatedAt,
            };
          }),
        ),
        nextCursor: null,
      };
    });
  }

  get(user: AuthUser, org: OrgContext, id: string) {
    return this.db.run(dbContext(user, org), async (tx) =>
      this.present(tx, await this.find(tx, org, id)),
    );
  }

  create(user: AuthUser, org: OrgContext, input: RecipeInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const product = await this.check(tx, org, input, null);
      const row = await tx.recipe.create({
        data: {
          organizationId: org.organizationId,
          productId: input.productId,
          title: input.title || product.name,
          description: input.description,
          batchYield: input.batchYield,
          ingredients: input.ingredients as Prisma.InputJsonValue,
          rules: input.rules,
          steps: input.steps as Prisma.InputJsonValue,
          media: input.media,
          createdById: user.userId,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'recipe.create',
        entity: 'recipe',
        entityId: row.id,
        after: row,
      });
      return this.present(tx, row);
    });
  }

  update(user: AuthUser, org: OrgContext, id: string, version: number, input: RecipeInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.find(tx, org, id);
      if (before.version !== version) throw Errors.versionConflict();
      const product = await this.check(tx, org, input, id);
      const result = await tx.recipe.updateMany({
        where: { id, version },
        data: {
          productId: input.productId,
          title: input.title || product.name,
          description: input.description,
          batchYield: input.batchYield,
          ingredients: input.ingredients as Prisma.InputJsonValue,
          rules: input.rules,
          steps: input.steps as Prisma.InputJsonValue,
          media: input.media,
          version: { increment: 1 },
        },
      });
      if (result.count !== 1) throw Errors.versionConflict();
      const after = await tx.recipe.findUniqueOrThrow({ where: { id } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'recipe.update',
        entity: 'recipe',
        entityId: id,
        before,
        after,
      });
      return this.present(tx, after);
    });
  }

  /** Taken off the list; cooks in progress keep their copy, and the row stays for history. */
  remove(user: AuthUser, org: OrgContext, id: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.find(tx, org, id);
      await tx.recipe.update({
        where: { id },
        data: { deletedAt: new Date(), version: { increment: 1 } },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'recipe.delete',
        entity: 'recipe',
        entityId: id,
        before,
      });
    });
  }

  private async find(tx: Tx, org: OrgContext, id: string) {
    const row = await tx.recipe.findFirst({
      where: { id, organizationId: org.organizationId, deletedAt: null },
    });
    if (!row) throw Errors.notFound('Recipe');
    return row;
  }

  /** The product is this organization's, has no other recipe, and every file and ingredient is ours. */
  private async check(tx: Tx, org: OrgContext, input: RecipeInput, recipeId: string | null) {
    const product = await tx.product.findFirst({
      where: { id: input.productId, organizationId: org.organizationId, deletedAt: null },
      select: { id: true, name: true },
    });
    if (!product) throw Errors.validation({ productId: ['Choose one of your products.'] });
    const other = await tx.recipe.findFirst({
      where: {
        organizationId: org.organizationId,
        productId: input.productId,
        deletedAt: null,
        ...(recipeId ? { NOT: { id: recipeId } } : {}),
      },
      select: { id: true },
    });
    if (other) {
      throw Errors.conflict(
        'RECIPE_EXISTS',
        `${product.name} already has a recipe. Edit that one.`,
      );
    }
    const keys = [...input.media, ...input.steps.flatMap((s) => s.media)];
    for (const m of keys) {
      const parsed = parseKey(m.key);
      const video = parsed && ['mp4', 'webm', 'mov'].includes(parsed.ext);
      if (
        !parsed ||
        parsed.organizationId !== org.organizationId ||
        parsed.kind !== 'recipe' ||
        (m.kind === 'video') !== Boolean(video)
      ) {
        throw Errors.validation({ media: ['Upload photos and videos with this recipe first.'] });
      }
    }
    const ids = [
      ...new Set(input.ingredients.flatMap((i) => (i.ingredientId ? [i.ingredientId] : []))),
    ];
    if (ids.length) {
      const found = await tx.ingredient.count({
        where: { id: { in: ids }, organizationId: org.organizationId },
      });
      if (found !== ids.length) {
        throw Errors.validation({ ingredients: ['Choose ingredients from your Ingredients.'] });
      }
    }
    const stepIds = input.steps.map((s) => s.id);
    if (new Set(stepIds).size !== stepIds.length) {
      throw Errors.validation({ steps: ['Each step needs its own id.'] });
    }
    return product;
  }

  private async present(tx: Tx, r: Prisma.RecipeGetPayload<object>) {
    const product = await tx.product.findUnique({
      where: { id: r.productId },
      select: { id: true, name: true, imageUrl: true },
    });
    const steps = r.steps as Step[];
    return {
      id: r.id,
      product,
      title: r.title,
      description: r.description,
      batchYield: r.batchYield,
      ingredients: r.ingredients as Ingredient[],
      rules: r.rules as string[],
      steps: await Promise.all(
        steps.map(async (s) => ({ ...s, media: await this.presentMedia(s.media) })),
      ),
      media: await this.presentMedia(r.media as Media[]),
      version: r.version,
      updatedAt: r.updatedAt,
    };
  }

  // ---------------------------------------------------------------- cooking

  /** The caller's cooks (admins: everyone's with all=true): cooking now, and finished today. */
  runs(user: AuthUser, org: OrgContext, all: boolean) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const everyone = all && org.actor !== 'employee';
      const since = new Date(Date.now() - 12 * 3600_000);
      const rows = await tx.recipeRun.findMany({
        where: {
          organizationId: org.organizationId,
          ...(everyone ? {} : { employeeId: user.userId }),
          OR: [{ status: 'cooking' }, { finishedAt: { gte: since } }],
        },
        orderBy: { createdAt: 'asc' },
      });
      const people = await orgPeople(
        tx,
        org.organizationId,
        rows.map((r) => r.employeeId),
      );
      const items = [];
      for (const r of rows) items.push(await this.presentRun(r, people.get(r.employeeId)));
      return { serverTime: new Date(), items, nextCursor: null };
    });
  }

  start(user: AuthUser, org: OrgContext, recipeId: string, batches: number) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const recipe = await this.find(tx, org, recipeId);
      const steps = recipe.steps as Step[];
      if (!steps.length) {
        throw Errors.unprocessable(
          'RECIPE_HAS_NO_STEPS',
          'Add steps to this recipe before cooking.',
        );
      }
      const snapshot: Snapshot = {
        title: recipe.title,
        productId: recipe.productId,
        batchYield: recipe.batchYield,
        ingredients: (recipe.ingredients as Ingredient[]).map((i) => ({
          ...i,
          quantity: i.quantity === null ? null : round2(i.quantity * batches),
        })),
        rules: recipe.rules as string[],
        steps,
      };
      const now = new Date();
      const run = await tx.recipeRun.create({
        data: {
          organizationId: org.organizationId,
          recipeId,
          employeeId: user.userId,
          batches,
          snapshot: snapshot as unknown as Prisma.InputJsonValue,
          stepIndex: 0,
          stepStartedAt: now,
          timers: withStepTimer([], steps, 0, now) as unknown as Prisma.InputJsonValue,
        },
      });
      const people = await orgPeople(tx, org.organizationId, [user.userId]);
      return this.presentRun(run, people.get(user.userId));
    });
  }

  /** Go to a step (next or back). A step with a timer starts it the first time it is reached. */
  move(user: AuthUser, org: OrgContext, id: string, toStep: number) {
    return this.change(user, org, id, (run, snap, now) => {
      if (toStep >= snap.steps.length) {
        throw Errors.validation({ toStep: ['There is no such step. Finish the cook instead.'] });
      }
      const timers =
        toStep > run.stepIndex ? withStepTimer(run.timers, snap.steps, toStep, now) : run.timers;
      return { stepIndex: toStep, stepStartedAt: now, timers };
    });
  }

  timer(
    user: AuthUser,
    org: OrgContext,
    id: string,
    input: { timerId: string; action: 'add' | 'restart' | 'dismiss'; seconds?: number },
  ) {
    return this.change(user, org, id, (run, snap, now) => {
      const timers = run.timers.map((t) => ({ ...t }));
      const t = timers.find((x) => x.id === input.timerId);
      if (!t) throw Errors.notFound('Timer');
      if (input.action === 'dismiss') t.dismissedAt = now.toISOString();
      if (input.action === 'add') {
        const from = Math.max(Date.parse(t.endsAt), now.getTime());
        t.endsAt = new Date(from + (input.seconds ?? 60) * 1000).toISOString();
        delete t.dismissedAt;
      }
      if (input.action === 'restart') {
        const seconds = snap.steps[t.step]?.timerSeconds ?? 60;
        t.endsAt = new Date(now.getTime() + seconds * 1000).toISOString();
        delete t.dismissedAt;
      }
      return { timers };
    });
  }

  finish(user: AuthUser, org: OrgContext, id: string, status: 'done' | 'stopped') {
    return this.change(user, org, id, (run, _snap, now) => ({
      status,
      finishedAt: now,
      // Timers still counting stop with the cook.
      timers: run.timers.map((t) => (t.dismissedAt ? t : { ...t, dismissedAt: now.toISOString() })),
    }));
  }

  private change(
    user: AuthUser,
    org: OrgContext,
    id: string,
    fn: (
      run: { stepIndex: number; timers: Timer[] },
      snap: Snapshot,
      now: Date,
    ) => {
      stepIndex?: number;
      stepStartedAt?: Date;
      timers?: Timer[];
      status?: string;
      finishedAt?: Date;
    },
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const run = await tx.recipeRun.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      // Each person cooks their own; admins may help with anyone's.
      if (!run || (run.employeeId !== user.userId && !orgCan(org, 'recipes.manage'))) {
        throw Errors.notFound('Cook');
      }
      if (run.status !== 'cooking') {
        throw Errors.conflict('COOK_FINISHED', 'This cook is already finished.');
      }
      const now = new Date();
      const next = fn(
        { stepIndex: run.stepIndex, timers: run.timers as unknown as Timer[] },
        run.snapshot as unknown as Snapshot,
        now,
      );
      const result = await tx.recipeRun.updateMany({
        where: { id, version: run.version },
        data: {
          ...next,
          ...(next.timers ? { timers: next.timers as unknown as Prisma.InputJsonValue } : {}),
          version: { increment: 1 },
        },
      });
      if (result.count !== 1) throw Errors.versionConflict();
      const after = await tx.recipeRun.findUniqueOrThrow({ where: { id } });
      const people = await orgPeople(tx, org.organizationId, [after.employeeId]);
      return this.presentRun(after, people.get(after.employeeId));
    });
  }

  private async presentRun(
    r: Prisma.RecipeRunGetPayload<object>,
    person: { id: string; name: string } | undefined,
  ) {
    const snap = r.snapshot as unknown as Snapshot;
    const now = Date.now();
    const batches = Number(r.batches);
    return {
      id: r.id,
      recipeId: r.recipeId,
      productId: snap.productId,
      title: snap.title,
      employee: person ? { id: person.id, name: person.name } : { id: r.employeeId, name: '' },
      batches,
      pieces: snap.batchYield ? Math.round(snap.batchYield * batches) : null,
      ingredients: snap.ingredients,
      rules: snap.rules,
      steps: await Promise.all(
        snap.steps.map(async (s) => ({ ...s, media: await this.presentMedia(s.media) })),
      ),
      stepIndex: r.stepIndex,
      stepStartedAt: r.stepStartedAt,
      timers: (r.timers as unknown as Timer[]).map((t) => ({
        ...t,
        dismissedAt: t.dismissedAt ?? null,
        done: Date.parse(t.endsAt) <= now,
      })),
      status: r.status,
      startedAt: r.createdAt,
      finishedAt: r.finishedAt,
      serverTime: new Date(now),
    };
  }
}

/** A step's timer, started when the step is first reached (one per step at a time). */
function withStepTimer(timers: Timer[], steps: Step[], index: number, now: Date): Timer[] {
  const step = steps[index];
  if (!step?.timerSeconds) return timers;
  const running = timers.some((t) => t.step === index && !t.dismissedAt);
  if (running) return timers;
  return [
    ...timers,
    {
      id: randomUUID().slice(0, 8),
      step: index,
      label: step.title,
      endsAt: new Date(now.getTime() + step.timerSeconds * 1000).toISOString(),
    },
  ];
}
