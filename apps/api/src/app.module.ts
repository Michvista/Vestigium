import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EnvModule, ENV } from './config/env.provider.js';
import type { Env } from './config/env.js';
import { dataSourceOptions } from './database/options.js';
import { ExamplesModule } from './examples/examples.module.js';
import { HealthController } from './health/health.controller.js';
import { SharesModule } from './shares/shares.module.js';
import { SolutionsModule } from './solutions/solutions.module.js';

@Module({
  imports: [
    EnvModule,
    TypeOrmModule.forRootAsync({
      inject: [ENV],
      useFactory: (e: Env) => dataSourceOptions(e.DATABASE_URL),
    }),
    // Saving and sharing are cheap, but nobody should be able to fill the database in a loop.
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 120 }]),
    SolutionsModule,
    SharesModule,
    ExamplesModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
