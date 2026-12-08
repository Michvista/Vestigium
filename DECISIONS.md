# Decisions

These are the choices made where the owner's request changed SPEC.md, or where SPEC.md was silent. Each records the simplest option that worked and why it was picked.

## Changes the owner asked for

### A NestJS + Postgres backend (the spec says "no backend, no database")
The owner asked for NestJS and Postgres. The backend stays small and leaves the spec's main promise intact: **nobody's code runs on the server.**
- Python still runs only in the visitor's browser, in Pyodide inside a Web Worker. The API never sees a run, only the saved text of a solution.
- The API does four things:
  - stores solutions (`/api/solutions`);
  - stores share links (`/api/shares`);
  - serves the example catalogue (`/api/examples`);
  - serves the built web app.
- The browser keeps working without the API:
  - drafts and saved solutions live in IndexedDB;
  - Share falls back to the spec's compressed `#z=` link;
  - examples fall back to the copies bundled into the web build.
- There are still **no accounts** ("Not in version 1"). Editing a stored solution needs the random **edit token** returned when it was created:
  - the browser keeps the token in IndexedDB;
  - the server stores only its SHA-256 hash and compares hashes in constant time.
- Share links are immutable snapshots, so a link always opens exactly what was shared:
  - identical snapshots are deduplicated by content hash, so the same link is returned again;
  - slugs are 10 characters from an alphabet with no look-alike characters.
- Rate limit: 120 requests per minute per IP (`@nestjs/throttler`).
- Body limit: 256 kB. Code is capped at 50,000 characters, with at most 100 plain-English steps.

### Sharing: API link first, hash link second
SPEC.md packs the solution into the URL after `#`. With a server available:
- Share creates `/s/<slug>`, which is short and easy to paste on a phone.
- If the server can't be reached, Share builds the spec's link instead: the solution is deflate-compressed with `CompressionStream` and put in `#z=…`.
- Both kinds of link open the same solution, including its title, inputs, plain-English steps, line links and "Show as" choices.

### One deployable
NestJS serves the static SvelteKit build itself, with these rules:
- every GET outside `/api` that isn't a file gets `200.html`, the SPA fallback;
- hashed files under `_app/immutable` are cached for a year.

`@nestjs/serve-static` was dropped because it only knows `index.html`, and adapter-static with `ssr = false` writes `200.html` only.

### A VS Code extension
The owner asked for something to install and use every day next to their LeetCode files. The extension (`apps/vscode`) reuses the same Studio component, built as a plain bundle by `apps/web/vite.embed.config.ts`, without the SvelteKit router.
- **Python runs in the extension host, not in the webview.** It uses Pyodide from npm in a Node `worker_threads` worker that speaks the same messages as the website's Web Worker. The webview gets a Worker-shaped bridge, so `PythonRunner` and its 10-second kill don't change. This avoids loading Web Workers and wasm from webview resource URLs, which VS Code restricts.
- **The file on disk is the code.** Saving the file replays it.
  - Title, inputs, plain-English steps and "Show as" choices are kept per file in the extension's global state.
  - A new file waits for its inputs before the first run.
- **The arrow is mirrored into the real editor** as decorations: a gutter arrow on `ran`, a dashed outline on `next`, red on an error line.
- **Save and Share are hidden in the extension:** there is no server, and a share link to a webview would be useless.
- The spec's "Not in version 1" `vestigium solution.py` terminal command is still not built. The extension serves the same need inside the editor.

### TypeScript (the owner's request; the spec says "Not in version 1: other languages")
`packages/tstrace` traces TypeScript into exactly the steps and analysis the Python side produces, so every picture, sentence and test carries over.
- **Instrumentation, not a debugger.** The TypeScript parser locates every statement, and text edits insert `__t(line, () => ({…visible names}))` before it.
  - Loop tests and `for…of`/`for…in` iterations also call `__t`, so a loop header is a step on every pass, as in Python.
  - Each traced function is wrapped in `__enter` / `try` / `__leave`, which gives `return` and `exception` events.
  - `ts.transpileModule` then strips the types. Line numbers come from the original file.
- **Same timing as the Python hook.** `__t` runs before the statement, so a step's `ran` is the frame's previous line and `next` is the coming one.
- **`this` is the receiver**, shown like Python's `self` (`this.cache`).
- **Values are encoded the Python way.** Arrays become `list`. `Map`, and plain objects used as maps, become `dict`, with integer-like keys turned back into numbers. `Set` becomes `set`, and class instances get fields. Non-integers and ±Infinity/NaN become strings, as Python floats do.
- **LeetCode's TypeScript built-ins** are provided: `ListNode`, `TreeNode`, `PriorityQueue`, `MinPriorityQueue`, `MaxPriorityQueue` and `Queue`.
  - Priority queues are drawn as their heap array, and the analysis marks their variables as heaps.
  - `Queue` is drawn as a deque.
  - Array methods are reported under Python's names (`push`→`append`, `shift`→`popleft`), so the stack and queue pictures recognise them.
- **Detection:** a top-level function that no other function calls is the entry point. Classes only means a design problem, and anything else runs as a script.
- **Not stepped through:** `async` functions and generators have no frame of their own, so their bodies run untraced.
- **TypeScript runs only in the VS Code extension**, in the same Node worker thread as Python with the same 10-second kill. It uses `node:vm` and TypeScript 5.9, because TypeScript 7's native compiler has no JavaScript API. The website stays Python-only.

### Kotlin (the owner's request)
`packages/kttrace` traces Kotlin into the same steps and analysis as the other two languages.
- **The Java debugger, not instrumentation.** Kotlin is compiled with the real compiler, then run in a second JVM under JDI (`java/vestigium/Trace.java`):
  - a breakpoint sits on every line of `solution.kt`; it fires before the line runs, which is exactly when Python's line hook fires, so `ran`/`next` mean the same thing;
  - a line split into pieces around inlined library code is still one step, unless the jump went backwards (a loop);
  - line numbers past the end of the file belong to inlined library code (`forEach`, `repeat`) and get no breakpoint; the lambda you pass in does;
  - a method-exit request gives `return` steps with the value, and exception events give `exception` steps (library-internal exceptions that never reach your code are ignored).
- **Why not instrument the source like TypeScript?** Kotlin has no parser in JavaScript worth trusting with rewrites, and the compiler's line table plus JDI gives exact lines and real values (including `var`s captured by lambdas, unwrapped from Kotlin's `Ref` boxes).
- **Values are read from fields, never by calling code** in the traced program: `ArrayList` → `list`, `HashMap`/`LinkedHashMap`/`TreeMap` → `dict` (in iteration order), `HashSet`/`TreeSet` → `set`, `ArrayDeque`/`LinkedList` → `deque`, `PriorityQueue` → its heap array (and the analysis marks it a heap, as in TypeScript), `Pair`/`Triple` → `tuple`, `StringBuilder` → text, your classes → fields. Boxed numbers and strings are cached by object id, and frames below the top are read once, because a frame's locals only change while it runs.
- **Generated code is hidden:** property getters/setters, data class members, `$default` stubs and an empty `class Solution` constructor are not frames. Local functions show their own name (`dfs`), lambdas show `<lambda>`.
- **LeetCode's Kotlin environment:** `ListNode`/`TreeNode` (`` `val` ``, `next`, `left`, `right`) are compiled alongside unless the file defines them, and `java.util` names (`PriorityQueue`, `TreeMap`, …) plus `kotlin.math.*` are imported. The imports go at the start of line 1, so no line number moves, and compiler columns on line 1 are shifted back.
- **Input and output:** a small driver (`Driver.java`) builds the arguments with reflection from the method's declared types (`IntArray`, `Array<IntArray>`, `List<List<Int>>`, `String`, `Char`, `ListNode?`, …), calls the method and prints the answer as LeetCode JSON (`Unit` returns print the first argument). Design problems use the two-line input. A file with `fun main()` runs as a script.
- **Static analysis** uses a small, forgiving Kotlin parser in JavaScript (`analyze.mjs`). Class properties used without `this.` are reported as `this.x`, because that is where the tracer shows them. `a / 2` and `shr 1` count as integer division for binary-search mids.
- **Where it runs:** only in the VS Code extension, and it needs a JDK 17+ on the user's machine (found via the `vestigium.javaHome` setting, `JAVA_HOME`, `PATH`, or macOS's `java_home`). The first Kotlin run downloads `kotlin-compiler-embeddable` 2.5.0 and its dependencies from Maven Central into the extension's storage, checking each jar's SHA-1. The tracer's Java files ship as source and are compiled once by the user's own `javac`, so the extension contains no binaries.
- **Speed:** the compiler stays loaded in a small server JVM (`Compile.java`), so after the first compile (about 4 s) a changed file compiles in about 0.6 s, and an unchanged file isn't recompiled. Tracing costs about 1 ms per step. The debugger stops a run after 8 seconds and returns what it recorded, before the extension's 10-second kill. Killing the worker closes the child processes' stdin, and both Java processes exit when it closes.

## Python side

- **The tracer is the spec's, unchanged in behaviour.** Two optional parameters were added, without touching the hook, `snap` or `enc` logic:
  - `env`: the globals dict to run in, so the prelude (LeetCode's `ListNode`, `TreeNode`, `List`, `Optional`, `deque`, `heapq`, …) is visible to the user's code;
  - `after(g)`: called inside the traced `try`, so the call to `Solution().method(...)` is traced as well.

  With neither parameter, `trace()` behaves exactly as written in the spec. Every listed tracer test passes, in both CPython and Pyodide.
- **The prelude stays out of the picture.** Prelude names are placed in a private `__builtins__` dict, so they never appear as user variables.
- **How the code is run:**
  - a `class Solution` with a public method that no other method calls becomes **solution** mode: the method's parameters become input boxes;
  - a file containing only classes becomes **design** mode (e.g. LRU Cache), driven by LeetCode's two-line input `["LRUCache","put",…]` / `[[2],[1,1],…]`;
  - anything else runs as a **script**.
- **Input parsing:**
  - `null`, `true` and `false` are swapped for Python names outside string literals, then `ast.literal_eval` parses the text;
  - parameters annotated `TreeNode` or `ListNode` (including `Optional[...]` and `List[...]` of them) are built LeetCode-style.
- **The printed answer** is the return value, serialized as LeetCode JSON. If the method returns `None` (in-place problems), the first argument is printed instead.
- **Static analysis uses `ast` in Python:**
  - it finds index variables, grids, heaps, DP tables, binary-search mids and conditions, and the cells each line reads and writes;
  - the TypeScript side evaluates index expressions with a tiny restricted evaluator: names, numbers, `+ - * //`, indexing and attributes. It never calls user code.
- **Floats** arrive as `repr` strings, as the spec's `enc` writes them, because `inf` and `nan` aren't valid JSON. The UI turns obvious float strings back into numbers. A side effect is that the string `"1.5"` and the float `1.5` look the same.
- **Run time limit:** the worker is killed **10 seconds after Python reports it has started the run**. Pyodide's first-load time doesn't count. A fresh worker is warmed up straight away, so the next run works.

## Pictures

- **The plugin shape** is `matches(ctx) → score` and `draw(ctx) → Scene`. `ctx` carries:
  - the whole run, so a layout can be fixed across steps and items don't jump;
  - the current step;
  - the subject (one structure);
  - the what-changed result.

  The highest score wins. Plugins marked "offer only" (intervals, segment tree, Fenwick tree) are listed under "Show as" but never chosen on their own, as the topic table says.
- **A Scene** is a list of keyed primitives: boxes, arrows, text, pointers and bands. The SVG renderer moves items by key with CSS transitions:
  - movement takes 350 ms at 1× speed;
  - it is instant with `prefers-reduced-motion`.
- **Layouts that stay put over the whole run:**
  - trees are laid out with d3-hierarchy over the union of every path seen in the run, so a node keeps its slot and an inverted tree visibly swaps sides;
  - singly linked lists get fixed slots for the whole run;
  - doubly linked lists (nodes with a `prev` field) are laid out per step, longest chain first, because an LRU cache keeps moving nodes to the front.
- **Never blank:** any object falls back to a boxes-and-arrows drawing, and loose variables always get a panel.
- **Recursion call tree:** a list that ever shrinks (a backtracking `path`) is not treated as a result list, so Subsets shows its 8 results and not every `append`.
- **Colour always comes with a word badge** (changed, read, hit, miss, done, waiting, returned), so no state depends on colour alone.

## Interface

- On top of the spec's left/right arrows and space, **Ctrl/⌘ + Enter runs** the code.
- **Plain English first** (a setting): the code stays hidden until three steps are written.
- **Tapping a line number** while a step is in linking mode links that line. Adding a step starts linking mode.
- **The terminal** shows output up to the current step. At the last step and in the finale it shows the whole output, because the answer is printed after the last traced line.
- **The finale** is a strip of up to 24 frames, preferring steps whose change score is ≥ 3. Clicking a frame jumps to that step.
- **Content-Security-Policy:** helmet's CSP header is turned off. A header CSP would block SvelteKit's inline start-up script, and the app has no third-party content to restrict. Pyodide is self-hosted from the `pyodide` npm package, so the site loads nothing from a CDN.

## Tooling

- **Current stable versions:** SvelteKit 3 (with the `#lib` alias instead of `$lib`), Svelte 5 runes, NestJS 12, TypeORM with migrations (`migrationsRun: true`), zod 4 validation via `StandardSchemaValidationPipe`, Pyodide 314, Vitest and Playwright.
- **No npm workspaces.** npm 10 crashed while installing the workspace, so each app has its own lockfile; the root `package.json` only runs scripts. The Docker build upgrades to npm 11 for the same reason.
- **NestJS Observe** (telemetry in the scaffold) was removed rather than wired up. The website sends no telemetry.
- **Usage counts (the owner's request: "how many people used it").** The VS Code extension and the landing page add 1 to anonymous public counters at abacus.jasoncameron.dev, a free counter service that needs no account and stores only numbers:
  - the extension (`apps/vscode/src/usage.ts`): `installs` the first time the player opens, `active-YYYY-MM` once a month per install, `lang-<language>` the first time an install plays that language. Each count is sent at most once (remembered in the extension's global state), with no code, file names or IDs. It is off when VS Code's telemetry is off or `vestigium.usageCounts` is false, and the extension tests turn it off;
  - the landing page: `site-visitors` once per browser (localStorage) and `downloads` per click on the download link.
  - `npm run stats` prints them. GitHub release download counts would be more exact, but this session can't create releases, and the static site has no server logs.
  - Limits: the counters are public, so anyone could add to them; a counter not touched for about 6 months expires; numbers are installs, not unique people (a reinstall or a second computer counts again).
- **Not built, per "Not in version 1":** languages other than Python, TypeScript and Kotlin (the last two only in the extension), accounts, AI explanations, third-party Python packages, a LeetCode problem database, and the `vestigium solution.py` CLI.
