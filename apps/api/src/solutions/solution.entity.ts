import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { Snapshot } from '../common/snapshot.schema.js';

/** A solution saved to the server. Editable only with the token returned when it was created. */
@Entity('solutions')
export class Solution {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 120 })
  title: string;

  @Column({ type: 'text' })
  code: string;

  @Column({ type: 'jsonb', default: {} })
  inputs: Snapshot['inputs'];

  @Column({ type: 'jsonb', default: [] })
  steps: Snapshot['steps'];

  @Column({ type: 'jsonb', default: {} })
  prefs: Snapshot['prefs'];

  @Column({ name: 'plain_first', type: 'boolean', default: false })
  plainFirst: boolean;

  @Column({ name: 'edit_token_hash', type: 'char', length: 64, select: false })
  editTokenHash: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
