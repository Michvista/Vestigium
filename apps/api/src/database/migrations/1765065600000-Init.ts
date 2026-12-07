import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Init1765065600000 implements MigrationInterface {
  name = 'Init1765065600000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto`);
    await q.query(`
      CREATE TABLE solutions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        title varchar(120) NOT NULL,
        code text NOT NULL,
        inputs jsonb NOT NULL DEFAULT '{}',
        steps jsonb NOT NULL DEFAULT '[]',
        prefs jsonb NOT NULL DEFAULT '{}',
        plain_first boolean NOT NULL DEFAULT false,
        edit_token_hash char(64) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`
      CREATE TABLE shares (
        slug varchar(16) PRIMARY KEY,
        snapshot jsonb NOT NULL,
        content_hash char(64) NOT NULL UNIQUE,
        view_count integer NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`
      CREATE TABLE examples (
        slug varchar(64) PRIMARY KEY,
        title varchar(120) NOT NULL,
        topic varchar(80) NOT NULL,
        code text NOT NULL,
        inputs jsonb NOT NULL DEFAULT '{}',
        steps jsonb NOT NULL DEFAULT '[]',
        expect jsonb NOT NULL DEFAULT '{}',
        position integer NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX examples_position_idx ON examples (position)`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE examples`);
    await q.query(`DROP TABLE shares`);
    await q.query(`DROP TABLE solutions`);
  }
}
