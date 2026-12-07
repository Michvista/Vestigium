import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type { Snapshot } from '../common/snapshot.schema.js';

/** One example per row of the topic table, seeded from packages/examples. */
@Entity('examples')
export class Example {
  @PrimaryColumn({ type: 'varchar', length: 64 })
  slug: string;

  @Column({ type: 'varchar', length: 120 })
  title: string;

  @Column({ type: 'varchar', length: 80 })
  topic: string;

  @Column({ type: 'text' })
  code: string;

  @Column({ type: 'jsonb', default: {} })
  inputs: Snapshot['inputs'];

  @Column({ type: 'jsonb', default: [] })
  steps: Snapshot['steps'];

  /** Which picture each structure should get, used by the topic-coverage tests. */
  @Column({ type: 'jsonb', default: {} })
  expect: Record<string, string>;

  @Column({ type: 'integer' })
  position: number;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
