// Copies the Pyodide runtime into static/pyodide so the site never depends on a CDN.
import { cpSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', 'pyodide');
const dest = join(root, 'static', 'pyodide');
const files = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];
mkdirSync(dest, { recursive: true });
for (const f of files) {
	if (!existsSync(join(src, f))) throw new Error(`pyodide file missing: ${f}`);
	cpSync(join(src, f), join(dest, f));
}
console.log(`copied pyodide runtime to ${dest}`);
