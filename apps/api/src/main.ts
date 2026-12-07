import { StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { loadEnv } from './config/env.js';

export async function createApp() {
  const env = loadEnv();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  configure(app, env.WEB_ORIGIN);
  return app;
}

export function configure(app: NestExpressApplication, origins: string) {
  app.useBodyParser('json', { limit: '256kb' });
  app.setGlobalPrefix('api', { exclude: [] });
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.enableCors({ origin: origins.split(',').map((s) => s.trim()) });
  app.use(
    helmet({
      // The page's Content-Security-Policy is a <meta> tag written by SvelteKit with hashes for
      // its inline start-up script; a second header policy here would block that script.
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.enableShutdownHooks();
}

if (process.env.NODE_ENV !== 'test') {
  const app = await createApp();
  await app.listen(loadEnv().PORT);
}
