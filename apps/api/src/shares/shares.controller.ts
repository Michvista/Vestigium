import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { snapshotSchema, type Snapshot } from '../common/snapshot.schema.js';
import { SharesService } from './shares.service.js';

const slugSchema = z.string().regex(/^[2-9a-zA-Z]{6,16}$/);

@Controller('shares')
export class SharesController {
  constructor(private readonly shares: SharesService) {}

  @Post()
  create(@Body({ schema: snapshotSchema }) body: Snapshot) {
    return this.shares.create(body);
  }

  @Get(':slug')
  open(@Param('slug', { schema: slugSchema }) slug: string) {
    return this.shares.open(slug);
  }
}
