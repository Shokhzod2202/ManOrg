import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { Errors } from '../common/errors';
import { IfMatchVersion } from '../common/if-match';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody, ZodQuery } from '../common/zod';
import { IngredientOrdersService } from './ingredient-orders.service';
import {
  type CreateIngredientOrderInput,
  createIngredientOrderSchema,
  type CreateTaskInput,
  createTaskSchema,
  listIngredientOrdersSchema,
  type UpdateIngredientOrderInput,
  updateIngredientOrderSchema,
  setIngredientOrderPriceSchema,
  type SetIngredientOrderPriceInput,
  type ListTasksInput,
  listTasksSchema,
  type TaskCommentInput,
  taskCommentSchema,
  type TaskReactionInput,
  taskReactionSchema,
  type UpdateTaskInput,
  updateTaskSchema,
  type VoluntaryTaskInput,
  voluntaryTaskSchema,
} from './tasks.schemas';
import { MAX_TASK_PHOTO_BYTES, TasksService } from './tasks.service';

const completeFields = z.object({ captureToken: z.string().min(10).max(200).optional() });

@Controller()
export class TasksController {
  constructor(
    private readonly tasks: TasksService,
    private readonly ingredientOrders: IngredientOrdersService,
  ) {}

  @Post('tasks')
  @RequireOrg('tasks.manage')
  create(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(createTaskSchema) body: CreateTaskInput,
  ) {
    return this.tasks.create(user, org, body);
  }

  /** Decided 2026-12-02: an employee logs work they did on their own; finished with a photo. */
  @Post('tasks/voluntary')
  @RequireOrg('tasks.complete')
  voluntary(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(voluntaryTaskSchema) body: VoluntaryTaskInput,
  ) {
    return this.tasks.voluntary(user, org, body);
  }

  /** Decided 2026-12-02: take back one's own voluntary task while it has no photo. */
  @Delete('tasks/:id')
  @RequireOrg('tasks.complete')
  @HttpCode(204)
  async cancelVoluntary(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @IfMatchVersion() version: number,
  ) {
    await this.tasks.cancelVoluntary(user, org, id, version);
  }

  @Get('tasks')
  @RequireOrg()
  list(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(listTasksSchema) query: ListTasksInput,
  ) {
    return this.tasks.list(user, org, query);
  }

  @Get('tasks/:id')
  @RequireOrg()
  get(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.tasks.get(user, org, id);
  }

  @Patch('tasks/:id')
  @RequireOrg('tasks.manage')
  update(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @IfMatchVersion() version: number,
    @ZodBody(updateTaskSchema) body: UpdateTaskInput,
  ) {
    return this.tasks.update(user, org, id, version, body);
  }

  @Post('tasks/:id/capture-token')
  @RequireOrg('tasks.complete')
  captureToken(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.tasks.captureToken(user, org, id);
  }

  @Post('tasks/:id/complete')
  @HttpCode(200)
  @RequireOrg('tasks.complete')
  @UseInterceptors(
    FileInterceptor('photo', { limits: { fileSize: MAX_TASK_PHOTO_BYTES, files: 1 } }),
  )
  complete(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() fields: unknown,
    @UploadedFile() photo: Express.Multer.File | undefined,
  ) {
    const parsed = completeFields.safeParse(fields ?? {});
    if (!parsed.success) throw Errors.validation({ captureToken: ['Invalid capture token.'] });
    return this.tasks.complete(user, org, id, parsed.data.captureToken, photo);
  }

  @Post('ingredient-orders')
  @RequireOrg('ingredients.order')
  orderIngredient(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(createIngredientOrderSchema) body: CreateIngredientOrderInput,
  ) {
    return this.ingredientOrders.create(user, org, body);
  }

  @Get('ingredient-orders')
  @RequireOrg()
  listIngredientOrders(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(listIngredientOrdersSchema) query: z.infer<typeof listIngredientOrdersSchema>,
  ) {
    return this.ingredientOrders.list(user, org, query.status);
  }

  /** Decided 2026-12-04: react to a done task (null takes the reaction back). */
  @Put('tasks/:id/reaction')
  @RequireOrg('tasks.feedback')
  react(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(taskReactionSchema) body: TaskReactionInput,
  ) {
    return this.tasks.react(user, org, id, body);
  }

  /** Decided 2026-12-04: comment on a done task; the person who did it is told. */
  @Post('tasks/:id/comments')
  @RequireOrg('tasks.feedback')
  comment(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(taskCommentSchema) body: TaskCommentInput,
  ) {
    return this.tasks.comment(user, org, id, body);
  }

  /** Decided 2026-12-03: change the amount or note of an order not bought yet. */
  @Patch('ingredient-orders/:id')
  @RequireOrg('ingredients.order')
  updateIngredientOrder(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(updateIngredientOrderSchema) body: UpdateIngredientOrderInput,
  ) {
    return this.ingredientOrders.update(user, org, id, body);
  }

  /** Decided 2026-12-08: an admin logs the pack price paid while shopping. */
  @Put('ingredient-orders/:id/price')
  @RequireOrg('ingredients.manage')
  setIngredientOrderPrice(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(setIngredientOrderPriceSchema) body: SetIngredientOrderPriceInput,
  ) {
    return this.ingredientOrders.setPrice(user, org, id, body);
  }

  /** Decided 2026-12-03: "Remind again" tells the admins once more about an order not bought. */
  @Post('ingredient-orders/:id/remind')
  @HttpCode(200)
  @RequireOrg('ingredients.order')
  remindIngredientOrder(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.ingredientOrders.remind(user, org, id);
  }

  @Post('ingredient-orders/:id/fulfil')
  @HttpCode(200)
  @RequireOrg('ingredients.fulfil')
  fulfil(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.ingredientOrders.advance(user, org, id, 'fulfil');
  }

  @Post('ingredient-orders/:id/check')
  @HttpCode(200)
  // Decided 2026-12-03: employees confirm the goods arrived too.
  @RequireOrg('ingredients.check')
  check(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.ingredientOrders.advance(user, org, id, 'check');
  }
}
