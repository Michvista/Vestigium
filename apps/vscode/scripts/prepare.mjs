// Gathers what the extension ships: the webview bundle (built from apps/web), the Python files and
// the TypeScript and Kotlin tracers.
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
// The Kotlin runner: its JavaScript, and the Java tracer the user's JDK compiles on first use.
const kt = join(root, '..', '..', 'packages', 'kttrace');
mkdirSync(join(root, 'worker', 'kttrace', 'java', 'vestigium'), { recursive: true });
for (const f of ['analyze.mjs', 'kotlin.mjs']) cpSync(join(kt, f), join(root, 'worker', 'kttrace', f));
for (const f of ['Json.java', 'Driver.java', 'Trace.java', 'Compile.java']) cpSync(join(kt, 'java', 'vestigium', f), join(root, 'worker', 'kttrace', 'java', 'vestigium', f));
console.log('prepared media/, python/, worker/tstrace/ and worker/kttrace/');
