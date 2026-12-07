import { StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
import helmet from 'helmet';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AppModule } from './app.module.js';
import { loadEnv } from './config/env.js';

export async function createApp() {
  const env = loadEnv();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  configure(app, env.WEB_ORIGIN);
  serveWeb(app, env.WEB_DIST);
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

/**
 * One deployable: the API also serves the built web app. The web app is a single-page app
 * (adapter-static writes 200.html), so any GET that is not /api and not a file gets 200.html.
 * Hashed files under _app/immutable never change, so browsers may keep them for a year.
 */
export function serveWeb(app: NestExpressApplication, dir: string) {
  const root = resolve(dir);
  if (!existsSync(join(root, '200.html'))) return;
  app.use(
    express.static(root, {
      index: false,
      setHeaders(res, path) {
        if (path.includes(`${join('_app', 'immutable')}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      },
    }),
  );
  app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/') || req.path === '/api') return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(join(root, '200.html'));
  });
}

if (process.env.NODE_ENV !== 'test') {
  const app = await createApp();
  await app.listen(loadEnv().PORT);
}
