import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody } from '../common/zod';
import { SourcesService } from './sources.service';

const name = z.string().trim().min(1, 'Enter a name.').max(80);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #2563eb.');
const createSchema = z.strictObject({ name, color: color.optional() });
const updateSchema = z
  .strictObject({ name: name.optional(), color: color.optional() })
  .refine((v) => v.name !== undefined || v.color !== undefined, 'Send name or color.');

/** Decided 2026-11-29: where ingredients are bought. */
@Controller('ingredient-sources')
export class SourcesController {
  constructor(private readonly sources: SourcesService) {}

  @Get()
  @RequireOrg('ingredients.order')
  list(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.sources.list(user, org);
  }

  @Post()
  @RequireOrg('ingredients.manage')
  create(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(createSchema) body: z.infer<typeof createSchema>,
  ) {
    return this.sources.create(user, org, body);
  }

  @Patch(':id')
  @RequireOrg('ingredients.manage')
  update(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(updateSchema) body: z.infer<typeof updateSchema>,
  ) {
    return this.sources.update(user, org, id, body);
  }

  @Delete(':id')
  @RequireOrg('ingredients.manage')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    await this.sources.remove(user, org, id);
  }
}
