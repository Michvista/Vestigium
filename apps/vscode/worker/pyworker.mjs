// Python for the VS Code extension: the same protocol as the website's py.worker.ts, but in a
// Node worker thread. The extension terminates this thread if a run takes over 10 seconds.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parentPort } from 'node:worker_threads';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

let ready = null;

async function boot() {
	const { loadPyodide } = await import('pyodide');
	const indexURL = dirname(require.resolve('pyodide/package.json')) + '/';
	const py = await loadPyodide({ indexURL, stdout: () => {}, stderr: () => {} });
	for (const f of ['tracer.py', 'vestigium.py']) {
		py.FS.writeFile(`/home/pyodide/${f}`, readFileSync(join(here, '..', 'python', f), 'utf8'));
	}
	py.runPython('import sys; sys.setrecursionlimit(3000)');
	const run = py.runPython('import vestigium, json\nvestigium.run');
	const detect = py.runPython('lambda s: json.dumps(vestigium.detect(s))');
	return { run, detect };
}

parentPort.on('message', async (msg) => {
	try {
		ready ??= boot();
		const py = await ready;
		if (msg.type === 'load') return parentPort.postMessage({ type: 'ready' });
		if (msg.type === 'detect') {
			return parentPort.postMessage({ type: 'detected', id: msg.id, info: JSON.parse(py.detect(msg.source)) });
		}
		const info = JSON.parse(py.detect(msg.source));
		// The 10-second clock starts here, after Pyodide has loaded.
		parentPort.postMessage({ type: 'started', id: msg.id });
		const out = JSON.parse(py.run(msg.source, JSON.stringify(info), JSON.stringify(msg.inputs), msg.maxSteps));
		parentPort.postMessage({ type: 'result', id: msg.id, out });
	} catch (err) {
		parentPort.postMessage({ type: 'crash', id: msg?.id ?? -1, msg: String(err) });
	}
});
