// Downloads VS Code (cached in .vscode-test) and runs suite.cjs inside it with this extension.
import { runTests } from '@vscode/test-electron';
import { cpSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
// A fresh profile each time. The Kotlin compiler the other tests downloaded is copied in, so
// the Kotlin part doesn't fetch 65 MB again (without it, the extension downloads it itself).
const userData = mkdtempSync(join(tmpdir(), 'vestigium-vscode-'));
const compiler = join(here, '..', '..', '..', '..', 'packages', 'kttrace', '.cache', 'kotlin-2.5.0');
if (existsSync(compiler)) cpSync(compiler, join(userData, 'User', 'globalStorage', 'vestigium.vestigium', 'kotlin-2.5.0'), { recursive: true });
// Tests must not add to the real usage counts.
mkdirSync(join(userData, 'User'), { recursive: true });
writeFileSync(join(userData, 'User', 'settings.json'), JSON.stringify({ 'telemetry.telemetryLevel': 'off', 'vestigium.usageCounts': false }));
await runTests({
	extensionDevelopmentPath: join(here, '..', '..'),
	extensionTestsPath: join(here, 'suite.cjs'),
	launchArgs: [join(here, 'workspace'), '--disable-extensions', '--disable-workspace-trust', '--no-sandbox', '--disable-gpu', `--user-data-dir=${userData}`]
});
