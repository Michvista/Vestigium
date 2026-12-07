import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configure, serveWeb } from '../src/main.js';
import { ExamplesService } from '../src/examples/examples.service.js';

describe('Vestigium API (e2e, real Postgres)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication<NestExpressApplication>({ bodyParser: false });
    configure(app, 'http://localhost:5173');
    const web = mkdtempSync(join(tmpdir(), 'vestigium-web-'));
    mkdirSync(join(web, '_app', 'immutable'), { recursive: true });
    writeFileSync(join(web, '200.html'), '<!doctype html><title>Vestigium</title>');
    writeFileSync(join(web, '_app', 'immutable', 'a.js'), 'export {}');
    serveWeb(app, web);
    await app.init();
    const db = app.get(DataSource);
    await db.query('TRUNCATE solutions, shares');
  });

  afterAll(async () => {
    await app?.close();
  });

  const snapshot = {
    title: 'Two sum',
    code: 'class Solution:\n    def twoSum(self, nums, target):\n        return []\n',
    inputs: { nums: '[2,7,11,15]', target: '9' },
    steps: [{ text: 'Remember each number', lines: [3] }],
    prefs: { 'var:seen': 'hashmap' },
  };

  it('reports health with the database up', async () => {
    const res = await request(app.getHttpServer()).get('/api/health').expect(200);
    expect(res.body).toEqual({ status: 'ok', database: 'up' });
  });

  describe('solutions', () => {
    let id = '';
    let token = '';

    it('creates a solution and returns an edit token once', async () => {
      const res = await request(app.getHttpServer()).post('/api/solutions').send(snapshot).expect(201);
      id = res.body.solution.id;
      token = res.body.editToken;
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
      expect(token.length).toBeGreaterThan(20);
      expect(res.body.solution.editTokenHash).toBeUndefined();
      expect(res.body.solution.plainFirst).toBe(false);
    });

    it('reads it back without the token hash', async () => {
      const res = await request(app.getHttpServer()).get(`/api/solutions/${id}`).expect(200);
      expect(res.body.code).toBe(snapshot.code);
      expect(res.body.steps).toEqual(snapshot.steps);
      expect(res.body.editTokenHash).toBeUndefined();
    });

    it('refuses an update without the right token', async () => {
      await request(app.getHttpServer()).put(`/api/solutions/${id}`).send(snapshot).expect(403);
      await request(app.getHttpServer()).put(`/api/solutions/${id}`).set('x-edit-token', 'nope').send(snapshot).expect(403);
    });

    it('updates with the token', async () => {
      const res = await request(app.getHttpServer())
        .put(`/api/solutions/${id}`)
        .set('x-edit-token', token)
        .send({ ...snapshot, title: 'Two sum, renamed' })
        .expect(200);
      expect(res.body.title).toBe('Two sum, renamed');
    });

    it('validates the body', async () => {
      const res = await request(app.getHttpServer()).post('/api/solutions').send({ code: 42 }).expect(400);
      expect(JSON.stringify(res.body)).toMatch(/code/);
    });

    it('404s for unknown ids and 400s for malformed ones', async () => {
      await request(app.getHttpServer()).get('/api/solutions/00000000-0000-4000-8000-000000000000').expect(404);
      await request(app.getHttpServer()).get('/api/solutions/not-a-uuid').expect(400);
    });

    it('deletes with the token', async () => {
      await request(app.getHttpServer()).delete(`/api/solutions/${id}`).set('x-edit-token', token).expect(204);
      await request(app.getHttpServer()).get(`/api/solutions/${id}`).expect(404);
    });
  });

  describe('shares', () => {
    it('makes a short link that opens the same snapshot', async () => {
      const made = await request(app.getHttpServer()).post('/api/shares').send(snapshot).expect(201);
      expect(made.body.slug).toMatch(/^[2-9a-zA-Z]{10}$/);
      const opened = await request(app.getHttpServer()).get(`/api/shares/${made.body.slug}`).expect(200);
      expect(opened.body.snapshot).toEqual({ ...snapshot, plainFirst: false });
    });

    it('gives the same link for the same snapshot', async () => {
      const a = await request(app.getHttpServer()).post('/api/shares').send(snapshot).expect(201);
      const b = await request(app.getHttpServer()).post('/api/shares').send({ ...snapshot, prefs: { ...snapshot.prefs } }).expect(201);
      expect(a.body.slug).toBe(b.body.slug);
    });

    it('404s for a link that does not exist', async () => {
      await request(app.getHttpServer()).get('/api/shares/zzzzzzzzzz').expect(404);
    });
  });

  describe('examples', () => {
    it('seeds one example per topic from packages/examples', async () => {
      await app.get(ExamplesService).seed();
      const res = await request(app.getHttpServer()).get('/api/examples').expect(200);
      expect(res.body.length).toBeGreaterThanOrEqual(19);
      const topics = new Set(res.body.map((e: { topic: string }) => e.topic));
      expect(topics.size).toBe(19);
      const one = await request(app.getHttpServer()).get('/api/examples/coin-change').expect(200);
      expect(one.body.code).toContain('def coinChange');
      expect(one.body.inputs).toEqual({ coins: '[1,2,5]', amount: '11' });
    });

    it('seeding twice changes nothing', async () => {
      const svc = app.get(ExamplesService);
      const a = await svc.seed();
      const b = await svc.seed();
      expect(a).toBe(b);
      const res = await request(app.getHttpServer()).get('/api/examples').expect(200);
      expect(res.body.length).toBe(a);
    });
  });

  describe('web app', () => {
    it('serves the single-page app for deep links such as /s/:slug and /e/:slug', async () => {
      for (const path of ['/', '/s/abcdefghij', '/e/binary-search']) {
        const res = await request(app.getHttpServer()).get(path).expect(200);
        expect(res.text).toContain('<title>Vestigium</title>');
      }
    });

    it('lets browsers keep hashed assets and still answers unknown API routes with JSON 404', async () => {
      const asset = await request(app.getHttpServer()).get('/_app/immutable/a.js').expect(200);
      expect(asset.headers['cache-control']).toContain('immutable');
      const res = await request(app.getHttpServer()).get('/api/nope').expect(404);
      expect(res.body.statusCode).toBe(404);
    });
  });
});
