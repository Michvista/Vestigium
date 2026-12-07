// Gathers what the extension ships: the webview bundle (built from apps/web) and the Python files.
import { cpSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const web = join(root, '..', 'web');

execSync('npm run build:vscode', { cwd: web, stdio: 'inherit' });
mkdirSync(join(root, 'python'), { recursive: true });
for (const f of ['tracer.py', 'vestigium.py']) cpSync(join(web, 'static', 'py', f), join(root, 'python', f));
// The TypeScript tracer runs in the extension's worker thread.
const ts = join(root, '..', '..', 'packages', 'tstrace');
mkdirSync(join(root, 'worker', 'tstrace'), { recursive: true });
for (const f of ['instrument.mjs', 'runtime.mjs']) cpSync(join(ts, f), join(root, 'worker', 'tstrace', f));
console.log('prepared media/, python/ and worker/tstrace/');
