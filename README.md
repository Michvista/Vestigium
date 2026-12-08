# Vestigium

**Watch your DSA solution run.** Paste a Python solution and a LeetCode-style input. An arrow walks down the code, and a picture of your data structures changes at every line: arrays with moving pointers, hash maps, linked lists, trees, heaps, graphs, grids, DP tables, call trees. A sentence says what changed, and the run ends with the answer typed into a terminal.

- **Plain English beside the code.** Write your own steps, link each to code lines, and watch them light up as those lines run.
- **"What changed" on every step**, e.g. *left moved from 0 to 3* or *seen now remembers 7 at index 1*. DP tables also draw arrows from the earlier cells each new cell used.
- **A finale** that replays the run as one strip, then prints the answer.

The build spec is [SPEC.md](SPEC.md). Choices it didn't cover are in [DECISIONS.md](DECISIONS.md).

## VS Code extension

Use it right beside your LeetCode files, in **Python, TypeScript or Kotlin**: the player opens next to the editor, and the line arrow moves in **your** editor. Python and TypeScript run inside the extension, so you don't need Python, Node, Docker or the server. Kotlin needs a JDK 17+ and downloads the Kotlin compiler on first use.

```sh
npm --prefix apps/web install && npm --prefix apps/vscode install
npm run package:vscode                          # → apps/vscode/vestigium.vsix
code --install-extension apps/vscode/vestigium.vsix
```

Or, in VS Code: Extensions view → **⋯** → **Install from VSIX…** and pick the file. Then open a `.py`, `.ts` or `.kt` file and press **Ctrl+Alt+V** (⌘⌥V on Mac). See [apps/vscode/README.md](apps/vscode/README.md).

## Architecture

```
┌────────────────────────── browser ───────────────────────────┐
│  SvelteKit app (static build)                                │
│   Studio ── Player (runes state) ── RunCache                 │
│     │          │                      │                      │
│     │          │      model/  diff · subjects · state        │
│     │          │      viz/    choose → plugins → Scene → SVG │
│     │          ▼                                             │
│     │   PythonRunner ──postMessage──► Web Worker             │
│     │   (10 s kill + respawn)          Pyodide 314           │
│     │                                  tracer.py (spec)      │
│     │                                  vestigium.py: inputs, │
│     │                                  LeetCode modes, ast   │
│     ▼                                                        │
│  store/  IndexedDB (draft, saved) · #z= hash links · /api    │
└──────────────────────────────┬───────────────────────────────┘
                               │ JSON (never runs code)
┌──────────────────────────────▼───────────────────────────────┐
│  NestJS 12 API  /api/solutions · /api/shares · /api/examples │
│  zod validation · throttling · helmet · serves the web build │
└──────────────────────────────┬───────────────────────────────┘
                         TypeORM + migrations
                        ┌──────▼──────┐
                        │  Postgres   │ solutions · shares · examples
                        └─────────────┘
```

**How a run works**
1. The code and inputs go to the worker.
2. `vestigium.py` detects the mode (`Solution` method, design class, or script) and parses the inputs into Python values, building `TreeNode`/`ListNode` LeetCode-style.
3. It runs the spec's tracer, then returns every step together with a static `ast` analysis of the code.
4. The trace hook fires *before* a line runs, so each step records `ran` (the line that just finished, which the picture shows) and `next` (the faint outline).
5. On the TypeScript side:
   - `findSubjects` splits each step into things to draw;
   - `computeChanges` writes the what-changed sentence and marks the cells read and written;
   - each subject goes to the best-scoring picture plugin (the user can override this with **Show as**).
6. Plugins return keyed `Scene` primitives, so items glide between steps instead of being redrawn.

**Where things live**

| Path | What |
| --- | --- |
| `apps/web/static/py/tracer.py` | The spec's tracer (plus optional `env`/`after` parameters) |
| `apps/web/static/py/vestigium.py` | Prelude, LeetCode input/output, mode detection, `ast` analysis |
| `apps/web/src/lib/engine/` | Worker and `PythonRunner` (time limit, restart) |
| `apps/web/src/lib/model/` | Trace types, value helpers, subjects, what-changed |
| `apps/web/src/lib/viz/` | Plugin system, layout cache, one file per picture family in `plugins/` |
| `apps/web/src/lib/store/` | Player state, IndexedDB, API client, hash links, examples |
| `apps/web/src/lib/components/` | Studio, Editor (CodeMirror 6), SceneView (SVG), panels, terminal, finale |
| `apps/api/src/` | `solutions/`, `shares/`, `examples/`, `health/`, `database/` (TypeORM options and migrations) |
| `apps/vscode/` | VS Code extension: webview with the same Studio (`apps/web/src/embed`), Python and TypeScript in a Node worker thread, Kotlin in Java child processes |
| `packages/tstrace/` | TypeScript tracer: instrumentation with the TypeScript parser, run in `node:vm` |
| `packages/kttrace/` | Kotlin tracer: Kotlin compiler + the Java debugger (JDI), and a Kotlin analyzer in JavaScript |
| `packages/examples/` | 23 example solutions covering every topic-table row; `examples.json` says which picture each one must pick |

## Usage counts

`npm run stats`, or the live page `/stats.html` on the landing site, shows how many people used the VS Code extension (installs, monthly use, per language), landing page visitors and download clicks. They are anonymous counters; see DECISIONS.md.

## Run it

**With Docker**, which needs nothing else installed:

```sh
docker compose up --build        # http://localhost:3000
```

**For development** (Node 22+, Postgres 15+, and Python 3.12+ for the Python tests):

```sh
createuser -s vestigium && createdb -O vestigium vestigium && createdb -O vestigium vestigium_test
# (password "vestigium", or set DATABASE_URL; see .env.example)
npm run install:all
npm run dev:api     # http://localhost:3000/api  (runs migrations and seeds the examples)
npm run dev:web     # http://localhost:5173      (proxies /api to :3000)
```

**For production without Docker:** run `npm run build`, then `node apps/api/dist/main.js`. That one process serves the site and the API on `PORT`.

### Environment (apps/api)

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `postgres://vestigium:vestigium@localhost:5432/vestigium` | Postgres |
| `PORT` | `3000` | HTTP port |
| `WEB_ORIGIN` | `http://localhost:5173` | Comma-separated CORS origins |
| `WEB_DIST` | `apps/web/build` | Built web app to serve (skipped if missing) |
| `EXAMPLES_DIR` | `packages/examples` | Examples seeded into the database at start-up |
| `DATABASE_URL_TEST` | `…/vestigium_test` | Database for the API e2e tests |

## Tests

```sh
cd apps/web
npm test             # Vitest: the spec's tracer tests, topic coverage, ten pasted solutions (real Pyodide in Node)
npm run test:py      # the same tracer tests in CPython
npm run build && (cd ../api && npm run build)
npm run test:e2e     # Playwright: production build served by NestJS + Postgres
                     #   (set CHROMIUM_PATH to use a preinstalled Chromium)
npm run check        # svelte-check

cd ../../packages/tstrace && npm test   # TypeScript tracer
cd ../kttrace && npm test               # Kotlin tracer (needs a JDK 17+; downloads the compiler once into .cache)

cd ../../apps/vscode
npm test             # the extension's worker bridge (Python, TypeScript, Kotlin), in Node
xvfb-run -a npm run test:vscode   # inside a real VS Code (downloads it once into .vscode-test)

cd ../api
npm test             # unit: snapshot schema, tokens
npm run test:e2e     # HTTP tests against a real Postgres (vestigium_test)
```

## API

| Method | Path | |
| --- | --- | --- |
| `POST` | `/api/solutions` | Save a snapshot. Returns `{solution, editToken}` |
| `GET` | `/api/solutions/:id` | Read a snapshot |
| `PUT`/`DELETE` | `/api/solutions/:id` | Requires header `x-edit-token` |
| `POST` | `/api/shares` | Returns `{slug}`; identical snapshots get the same slug |
| `GET` | `/api/shares/:slug` | Read a shared snapshot |
| `GET` | `/api/examples`, `/api/examples/:slug` | Example catalogue |
| `GET` | `/api/health` | `{status, database}` |

A snapshot is `{title, code, inputs, steps: [{text, lines}], prefs, plainFirst}`.
