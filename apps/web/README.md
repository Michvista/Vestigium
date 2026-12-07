# @vestigium/web

SvelteKit (static build) with Pyodide in a Web Worker, CodeMirror 6 and SVG pictures. See the [root README](../../README.md) for the architecture and how to run it.

```sh
npm run dev          # :5173, proxies /api to :3000; copies Pyodide into static/ first
npm test             # Vitest, with real Pyodide in Node
npm run test:py      # tracer tests in CPython
npm run test:e2e     # Playwright, against the production build served by the API
```
