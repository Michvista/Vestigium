import { join } from 'node:path';
import { z } from 'zod';

const here = import.meta.dirname;

/** Environment, checked once at start-up. */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().default('postgres://vestigium:vestigium@localhost:5432/vestigium'),
  /** Comma-separated origins allowed to call the API from a browser (the web app in dev). */
  WEB_ORIGIN: z.string().default('http://localhost:5173'),
  /** Where the built web app lives; served by the API when it exists. */
  WEB_DIST: z.string().default(join(here, '..', '..', '..', 'web', 'build')),
  /** Example solutions that are seeded into the database on start-up. */
  EXAMPLES_DIR: z.string().default(join(here, '..', '..', '..', '..', 'packages', 'examples')),
  /** Public address of the site, used to build share links. */
  PUBLIC_URL: z.string().default('http://localhost:5173'),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(raw: Record<string, string | undefined> = process.env): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid environment: ${parsed.error.message}`);
  }
  return parsed.data;
}
