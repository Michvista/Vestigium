import { Inject, Injectable, Logger, NotFoundException, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Repository } from 'typeorm';
import { z } from 'zod';
import { ENV } from '../config/env.provider.js';
import type { Env } from '../config/env.js';
import { plainStepSchema } from '../common/snapshot.schema.js';
import { Example } from './example.entity.js';

const manifestSchema = z.array(
  z.object({
    slug: z.string(),
    title: z.string(),
    topic: z.string(),
    file: z.string().regex(/^[\w.-]+\.py$/),
    inputs: z.record(z.string(), z.string()).default({}),
    expect: z.record(z.string(), z.string()).default({}),
    steps: z.array(plainStepSchema).default([]),
  }),
);

@Injectable()
export class ExamplesService implements OnApplicationBootstrap {
  private readonly log = new Logger(ExamplesService.name);

  constructor(
    @InjectRepository(Example) private readonly repo: Repository<Example>,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Keep the examples table in step with packages/examples on every start. */
  async onApplicationBootstrap() {
    try {
      const count = await this.seed();
      this.log.log(`Seeded ${count} examples`);
    } catch (e) {
      this.log.warn(`Examples were not seeded: ${(e as Error).message}`);
    }
  }

  async seed(dir = this.env.EXAMPLES_DIR): Promise<number> {
    const manifest = manifestSchema.parse(JSON.parse(await readFile(join(dir, 'examples.json'), 'utf8')));
    const rows = await Promise.all(
      manifest.map(async (m, position) => ({
        slug: m.slug,
        title: m.title,
        topic: m.topic,
        code: await readFile(join(dir, 'py', m.file), 'utf8'),
        inputs: m.inputs,
        steps: m.steps,
        expect: m.expect,
        position,
      })),
    );
    await this.repo.manager.transaction(async (tx) => {
      await tx.upsert(Example, rows, ['slug']);
      const keep = rows.map((r) => r.slug);
      await tx.createQueryBuilder().delete().from(Example).where('slug NOT IN (:...keep)', { keep }).execute();
    });
    return rows.length;
  }

  list() {
    return this.repo.find({ order: { position: 'ASC' }, select: { slug: true, title: true, topic: true, position: true } });
  }

  async get(slug: string) {
    const found = await this.repo.findOneBy({ slug });
    if (!found) throw new NotFoundException('No example with that name');
    return found;
  }
}
