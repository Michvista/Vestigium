// Downloads VS Code (cached in .vscode-test) and runs suite.cjs inside it with this extension.
import { runTests } from '@vscode/test-electron';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
await runTests({
	extensionDevelopmentPath: join(here, '..', '..'),
	extensionTestsPath: join(here, 'suite.cjs'),
	launchArgs: [join(here, 'workspace'), '--disable-extensions', '--disable-workspace-trust', '--no-sandbox', '--disable-gpu']
});
