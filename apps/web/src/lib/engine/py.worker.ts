/// <reference lib="webworker" />
// Runs Python in the browser. The page kills this worker if a run takes too long.

type Req = { type: 'run'; id: number; source: string; inputs: Record<string, string>; maxSteps: number } | { type: 'detect'; id: number; source: string } | { type: 'load' };

let ready: Promise<{ run: (...a: unknown[]) => string; detect: (s: string) => string }> | null = null;

async function boot() {
	const base = new URL('/', self.location.href).href;
	const mod = await import(/* @vite-ignore */ `${base}pyodide/pyodide.mjs`);
	const py = await mod.loadPyodide({ indexURL: `${base}pyodide/` });
	const [tracer, runner] = await Promise.all([fetch(`${base}py/tracer.py`).then((r) => r.text()), fetch(`${base}py/vestigium.py`).then((r) => r.text())]);
	py.FS.writeFile('/home/pyodide/tracer.py', tracer);
	py.FS.writeFile('/home/pyodide/vestigium.py', runner);
	py.runPython('import sys; sys.setrecursionlimit(3000)');
	const run = py.runPython('import vestigium, json\nvestigium.run');
	const detect = py.runPython('lambda s: json.dumps(vestigium.detect(s))');
	return { run, detect };
}

function load() {
	if (!ready) ready = boot();
	return ready;
}

self.onmessage = async (e: MessageEvent<Req>) => {
	const msg = e.data;
	try {
		const py = await load();
		if (msg.type === 'load') {
			self.postMessage({ type: 'ready' });
			return;
		}
		if (msg.type === 'detect') {
			self.postMessage({ type: 'detected', id: msg.id, info: JSON.parse(py.detect(msg.source)) });
			return;
		}
		const info = JSON.parse(py.detect(msg.source));
		// The 10-second clock starts here, after Pyodide has loaded.
		self.postMessage({ type: 'started', id: msg.id });
		const out = JSON.parse(py.run(msg.source, JSON.stringify(info), JSON.stringify(msg.inputs), msg.maxSteps));
		self.postMessage({ type: 'result', id: msg.id, out });
	} catch (err) {
		self.postMessage({ type: 'crash', id: (msg as { id?: number }).id ?? -1, msg: String(err) });
	}
};
