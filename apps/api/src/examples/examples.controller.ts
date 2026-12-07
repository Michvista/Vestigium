import { Controller, Get, Param } from '@nestjs/common';
import { z } from 'zod';
import { ExamplesService } from './examples.service.js';

@Controller('examples')
export class ExamplesController {
  constructor(private readonly examples: ExamplesService) {}

  @Get()
  list() {
    return this.examples.list();
  }

  @Get(':slug')
  get(@Param('slug', { schema: z.string().regex(/^[a-z0-9-]{1,64}$/) }) slug: string) {
    return this.examples.get(slug);
  }
}
