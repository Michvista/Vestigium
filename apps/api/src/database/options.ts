import type { DataSourceOptions } from 'typeorm';
import { Example } from '../examples/example.entity.js';
import { Share } from '../shares/share.entity.js';
import { Solution } from '../solutions/solution.entity.js';
import { Init1765065600000 } from './migrations/1765065600000-Init.js';

/** One place for the database settings, used by the app and by the migration CLI. */
export function dataSourceOptions(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    entities: [Solution, Share, Example],
    migrations: [Init1765065600000],
    migrationsRun: true,
    synchronize: false,
    logging: ['error', 'warn'],
  };
}
