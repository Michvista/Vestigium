import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'node:crypto';
import type { Repository } from 'typeorm';
import type { Snapshot } from '../common/snapshot.schema.js';
import { shortId } from '../common/tokens.js';
import { Share } from './share.entity.js';

/** Stable JSON, so the same snapshot always hashes the same way. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

@Injectable()
export class SharesService {
  constructor(@InjectRepository(Share) private readonly repo: Repository<Share>) {}

  /** Sharing the same thing twice gives the same link. */
  async create(snapshot: Snapshot): Promise<{ slug: string; created: boolean }> {
    const contentHash = createHash('sha256').update(canonical(snapshot)).digest('hex');
    const existing = await this.repo.findOneBy({ contentHash });
    if (existing) return { slug: existing.slug, created: false };
    for (let attempt = 0; attempt < 5; attempt++) {
      const slug = shortId();
      const result = await this.repo
        .createQueryBuilder()
        .insert()
        .values({ slug, snapshot, contentHash })
        .orIgnore()
        .returning(['slug'])
        .execute();
      if (result.raw.length) return { slug, created: true };
      const raced = await this.repo.findOneBy({ contentHash });
      if (raced) return { slug: raced.slug, created: false };
    }
    throw new Error('Could not allocate a share link');
  }

  async open(slug: string): Promise<{ slug: string; snapshot: Snapshot; createdAt: Date }> {
    const share = await this.repo.findOneBy({ slug });
    if (!share) throw new NotFoundException('This link does not exist');
    await this.repo.increment({ slug }, 'viewCount', 1);
    return { slug: share.slug, snapshot: share.snapshot, createdAt: share.createdAt };
  }
}
