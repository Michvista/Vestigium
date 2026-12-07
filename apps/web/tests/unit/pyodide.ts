// Runs the real Python side (static/py) inside Pyodide in Node, exactly as the worker does.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPyodide } from 'pyodide';
import type { CodeInfo, Trace } from '../../src/lib/model/types';

const root = join(import.meta.dirname, '..', '..');
let py: Awaited<ReturnType<typeof loadPyodide>> | null = null;
let runFn: (...a: unknown[]) => string;
let detectFn: (s: string) => string;

export async function boot() {
	if (py) return;
	py = await loadPyodide({ indexURL: join(root, 'node_modules', 'pyodide') + '/' });
	py.FS.writeFile('/home/pyodide/tracer.py', readFileSync(join(root, 'static/py/tracer.py'), 'utf8'));
	py.FS.writeFile('/home/pyodide/vestigium.py', readFileSync(join(root, 'static/py/vestigium.py'), 'utf8'));
	runFn = py.runPython('import vestigium, json\nvestigium.run');
	detectFn = py.runPython('lambda s: json.dumps(vestigium.detect(s))');
}

export function detect(source: string): CodeInfo {
	return JSON.parse(detectFn(source));
}

export function run(source: string, inputs: Record<string, string> = {}, maxSteps = 2000): Trace & Record<string, unknown> {
	const info = detect(source);
	return JSON.parse(runFn(source, JSON.stringify(info), JSON.stringify(inputs), maxSteps));
}

export const examplesDir = join(root, '..', '..', 'packages', 'examples');
