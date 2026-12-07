// The extension's code runner: Python (Pyodide), TypeScript and Kotlin, in a Node worker thread.
// It speaks the same messages as the website's py.worker.ts. The extension terminates this
// thread if a run takes over 10 seconds. Kotlin compiles and runs in Java child processes.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parentPort, workerData } from 'node:worker_threads';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

let python = null;
let typescript = null;
let kotlin = null;

async function bootPython() {
	const { loadPyodide } = await import('pyodide');
	const indexURL = dirname(require.resolve('pyodide/package.json')) + '/';
	const py = await loadPyodide({ indexURL, stdout: () => {}, stderr: () => {} });
	for (const f of ['tracer.py', 'vestigium.py']) {
		py.FS.writeFile(`/home/pyodide/${f}`, readFileSync(join(here, '..', 'python', f), 'utf8'));
	}
	py.runPython('import sys; sys.setrecursionlimit(3000)');
	const run = py.runPython('import vestigium, json\nvestigium.run');
	const detect = py.runPython('lambda s: json.dumps(vestigium.detect(s))');
	return {
		detect: (s) => JSON.parse(detect(s)),
		run: (s, info, inputs, max) => JSON.parse(run(s, JSON.stringify(info), JSON.stringify(inputs), max))
	};
}

async function bootTypescript() {
	const t = await import('./tstrace/runtime.mjs');
	return { detect: (s) => t.detect(s), run: (s, info, inputs, max) => t.run(s, info, inputs, max) };
}

async function bootKotlin() {
	const k = await import('./kttrace/kotlin.mjs');
	const runner = k.createKotlin({
		storage: workerData?.storage,
		javaHome: workerData?.javaHome,
		onStatus: (text) => parentPort.postMessage({ type: 'status', text })
	});
	return { detect: (s) => runner.detect(s), run: (s, info, inputs, max, started) => runner.run(s, info, inputs, max, started), dispose: () => runner.dispose() };
}

function lang(msg) {
	if (msg.lang === 'typescript') return (typescript ??= bootTypescript());
	if (msg.lang === 'kotlin') return (kotlin ??= bootKotlin());
	return (python ??= bootPython());
}

parentPort.on('message', async (msg) => {
	try {
		// Answer straight away; each language loads the first time it is used.
		if (msg.type === 'load') return parentPort.postMessage({ type: 'ready' });
		if (msg.type === 'stop') return void (kotlin && (await kotlin).dispose());
		const runner = await lang(msg);
		if (msg.type === 'detect') return parentPort.postMessage({ type: 'detected', id: msg.id, info: runner.detect(msg.source) });
		const info = runner.detect(msg.source);
		// The 10-second clock starts here, after the language has loaded (and Kotlin has compiled).
		const started = () => parentPort.postMessage({ type: 'started', id: msg.id });
		if (msg.lang !== 'kotlin') started();
		const out = await runner.run(msg.source, info, msg.inputs, msg.maxSteps, started);
		// JSON round trip: the same plain data the Python side returns
		parentPort.postMessage({ type: 'result', id: msg.id, out: JSON.parse(JSON.stringify(out)) });
	} catch (err) {
		parentPort.postMessage({ type: 'crash', id: msg?.id ?? -1, msg: err instanceof Error ? err.message : String(err) });
	}
});
