import { Module } from '@nestjs/common';
import { RecipesController } from './recipes.controller';
import { RecipesService } from './recipes.service';

/** Decided 2026-11-30: recipes for products and cooking from them. */
@Module({
  controllers: [RecipesController],
  providers: [RecipesService],
})
export class RecipesModule {}
