# @vestigium/api

NestJS 12 + TypeORM + Postgres. It stores solutions and share links, serves the example catalogue, and serves the built web app. It never runs user code. See the [root README](../../README.md) for setup, environment variables and the API table, and [DECISIONS.md](../../DECISIONS.md) for why it exists.

```sh
npm run start:dev    # watch mode on :3000; runs migrations and seeds examples
npm test             # unit tests
npm run test:e2e     # HTTP tests against DATABASE_URL_TEST
```
