import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import type { Snapshot } from '../common/snapshot.schema.js';

/** An immutable snapshot behind a short link, so a shared link always opens the same thing. */
@Entity('shares')
export class Share {
  @PrimaryColumn({ type: 'varchar', length: 16 })
  slug: string;

  @Column({ type: 'jsonb' })
  snapshot: Snapshot;

  @Column({ name: 'content_hash', type: 'char', length: 64, unique: true })
  contentHash: string;

  @Column({ name: 'view_count', type: 'integer', default: 0 })
  viewCount: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
