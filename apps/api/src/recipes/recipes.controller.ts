import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { IfMatchVersion } from '../common/if-match';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody, ZodQuery } from '../common/zod';
import {
  moveRunSchema,
  type RecipeInput,
  recipeSchema,
  runListSchema,
  startRunSchema,
  timerActionSchema,
} from './recipes.schemas';
import { MAX_RECIPE_VIDEO_BYTES, RecipesService } from './recipes.service';

/** Decided 2026-11-30: recipes for products, and cooking from them (several at once). */
@Controller()
export class RecipesController {
  constructor(private readonly recipes: RecipesService) {}

  @Post('recipe-media')
  @HttpCode(201)
  @RequireOrg('recipes.manage')
  @UseInterceptors(
    // Larger files are cut off by the upload parser and answered with 413.
    FileInterceptor('file', { limits: { fileSize: MAX_RECIPE_VIDEO_BYTES, files: 1 } }),
  )
  upload(@CurrentOrg() org: OrgContext, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.recipes.uploadMedia(org, file);
  }

  @Get('recipes')
  @RequireOrg('recipes.read')
  list(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.recipes.list(user, org);
  }

  @Get('recipes/:id')
  @RequireOrg('recipes.read')
  get(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.recipes.get(user, org, id);
  }

  @Post('recipes')
  @RequireOrg('recipes.manage')
  create(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(recipeSchema) body: RecipeInput,
  ) {
    return this.recipes.create(user, org, body);
  }

  @Put('recipes/:id')
  @RequireOrg('recipes.manage')
  update(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @IfMatchVersion() version: number,
    @ZodBody(recipeSchema) body: RecipeInput,
  ) {
    return this.recipes.update(user, org, id, version, body);
  }

  @Delete('recipes/:id')
  @RequireOrg('recipes.manage')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    await this.recipes.remove(user, org, id);
  }

  @Get('recipe-runs')
  @RequireOrg('recipes.cook')
  runs(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(runListSchema) query: z.infer<typeof runListSchema>,
  ) {
    return this.recipes.runs(user, org, query.all === 'true');
  }

  @Post('recipe-runs')
  @RequireOrg('recipes.cook')
  start(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(startRunSchema) body: z.infer<typeof startRunSchema>,
  ) {
    return this.recipes.start(user, org, body.recipeId, body.batches);
  }

  @Post('recipe-runs/:id/step')
  @RequireOrg('recipes.cook')
  @HttpCode(200)
  move(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(moveRunSchema) body: z.infer<typeof moveRunSchema>,
  ) {
    return this.recipes.move(user, org, id, body.toStep);
  }

  @Post('recipe-runs/:id/timer')
  @RequireOrg('recipes.cook')
  @HttpCode(200)
  timer(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(timerActionSchema) body: z.infer<typeof timerActionSchema>,
  ) {
    return this.recipes.timer(user, org, id, body);
  }

  @Post('recipe-runs/:id/finish')
  @RequireOrg('recipes.cook')
  @HttpCode(200)
  finish(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.recipes.finish(user, org, id, 'done');
  }

  @Post('recipe-runs/:id/stop')
  @RequireOrg('recipes.cook')
  @HttpCode(200)
  stop(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.recipes.finish(user, org, id, 'stopped');
  }
}
