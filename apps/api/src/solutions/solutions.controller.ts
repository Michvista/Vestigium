import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { snapshotSchema, type Snapshot } from '../common/snapshot.schema.js';
import { SolutionsService } from './solutions.service.js';

@Controller('solutions')
export class SolutionsController {
  constructor(private readonly solutions: SolutionsService) {}

  /** Save a new solution. The edit token in the answer is the only way to change it later. */
  @Post()
  create(@Body({ schema: snapshotSchema }) body: Snapshot) {
    return this.solutions.create(body);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.solutions.get(id);
  }

  @Put(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-edit-token') token: string | undefined,
    @Body({ schema: snapshotSchema }) body: Snapshot,
  ) {
    return this.solutions.update(id, token, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string, @Headers('x-edit-token') token: string | undefined) {
    return this.solutions.remove(id, token);
  }
}
