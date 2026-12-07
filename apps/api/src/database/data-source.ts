// Used by the TypeORM CLI: npm run migration:run / migration:revert
import { DataSource } from 'typeorm';
import { loadEnv } from '../config/env.js';
import { dataSourceOptions } from './options.js';

export default new DataSource(dataSourceOptions(loadEnv().DATABASE_URL));
