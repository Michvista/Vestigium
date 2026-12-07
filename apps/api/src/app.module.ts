import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ServeStaticModule } from '@nestjs/serve-static';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { existsSync } from 'node:fs';
import { EnvModule, ENV } from './config/env.provider.js';
import { loadEnv, type Env } from './config/env.js';
import { dataSourceOptions } from './database/options.js';
import { ExamplesModule } from './examples/examples.module.js';
import { HealthController } from './health/health.controller.js';
import { SharesModule } from './shares/shares.module.js';
import { SolutionsModule } from './solutions/solutions.module.js';

const env = loadEnv();

@Module({
  imports: [
    EnvModule,
    TypeOrmModule.forRootAsync({
      inject: [ENV],
      useFactory: (e: Env) => dataSourceOptions(e.DATABASE_URL),
    }),
    // Saving and sharing are cheap, but nobody should be able to fill the database in a loop.
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 120 }]),
    // One deployable: the API also serves the built web app (an SPA with 200.html as fallback).
    ...(existsSync(env.WEB_DIST)
      ? [
          ServeStaticModule.forRoot({
            rootPath: env.WEB_DIST,
            exclude: ['/api/{*path}'],
            serveStaticOptions: { fallthrough: true },
            renderPath: '/{*path}',
          }),
        ]
      : []),
    SolutionsModule,
    SharesModule,
    ExamplesModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
