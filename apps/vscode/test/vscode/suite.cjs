// Runs inside a real VS Code (see run.mjs): open a Python file, visualize it, check it plays;
// then a TypeScript file and a Kotlin file.
const assert = require('node:assert/strict');
const path = require('node:path');
const vscode = require('vscode');

const until = async (what, fn, ms = 90_000) => {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		const v = fn();
		if (v) return v;
		await new Promise((r) => setTimeout(r, 200));
	}
	if (process.env.VESTIGIUM_SHOT_FAIL) require('node:child_process').execSync(`import -window root ${process.env.VESTIGIUM_SHOT_FAIL}`);
	throw new Error(`timed out waiting for ${what}; last events: ${JSON.stringify(globalThis.__events?.slice(-12))}`);
};

exports.run = async () => {
	const ext = vscode.extensions.getExtension('vestigium.vestigium');
	assert.ok(ext, 'extension is installed');
	const api = await ext.activate();
	globalThis.__events = api.events;
	const file = path.join(__dirname, 'workspace', 'bubble-sort.py');
	const doc = await vscode.workspace.openTextDocument(file);
	await vscode.window.showTextDocument(doc);

	await vscode.commands.executeCommand('vestigium.open');
	await until('the webview to load', () => api.events.some((e) => e.type === 'ready'));
	const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs).map((t) => t.label);
	assert.ok(tabs.includes('▶ bubble-sort.py'), `player tab open: ${tabs.join(', ')}`);

	// A new file waits for its inputs; "Run again" plays it.
	await vscode.commands.executeCommand('vestigium.run');
	await until('steps with lines from the file', () => api.events.filter((e) => e.type === 'step' && e.ran && e.ran >= 3).length > 3);
	await until('the solution to be saved for this file', () => api.events.some((e) => e.type === 'save'));
	// Optional screenshot of the whole window (under Xvfb): VESTIGIUM_SHOT=/path/shot.png
	if (process.env.VESTIGIUM_SHOT) {
		await new Promise((r) => setTimeout(r, 2500));
		require('node:child_process').execSync(`import -window root ${process.env.VESTIGIUM_SHOT}`);
	}

	// Saving a broken file replays it and the error line is reported back to the editor.
	const editor = vscode.window.visibleTextEditors.find((e) => e.document === doc);
	await editor.edit((b) => b.insert(new vscode.Position(doc.lineCount, 0), 'nums[99]\n'));
	const before = api.events.length;
	await doc.save();
	await until('the IndexError line to be marked', () => api.events.slice(before).some((e) => e.type === 'step' && e.error === doc.lineCount - 1));
	await editor.edit((b) => b.delete(doc.lineAt(doc.lineCount - 2).rangeIncludingLineBreak));
	await doc.save();

	// TypeScript: switching to a .ts file moves the player to it; with its inputs saved it plays.
	const tsFile = path.join(__dirname, 'workspace', 'two-sum.ts');
	const tsDoc = await vscode.workspace.openTextDocument(tsFile);
	const from = api.events.length;
	await vscode.window.showTextDocument(tsDoc, vscode.ViewColumn.One);
	await until('the TypeScript file to load', () => vscode.window.tabGroups.all.flatMap((g) => g.tabs).some((t) => t.label === '▶ two-sum.ts'));
	await vscode.commands.executeCommand('vestigium.run');
	// no inputs yet: the run stops at the inputs, so give them through the saved extras
	await until('the first save for the TypeScript file', () => api.events.slice(from).some((e) => e.type === 'save'));
	await api.setInputs(tsDoc.uri, { nums: '[2,7,11,15]', target: '9' });
	const runFrom = api.events.length;
	await vscode.commands.executeCommand('vestigium.run');
	await until('TypeScript steps on the right lines', () => api.events.slice(runFrom).filter((e) => e.type === 'step' && e.ran >= 2 && e.ran <= 8).length > 3);
	if (process.env.VESTIGIUM_SHOT_TS) {
		await new Promise((r) => setTimeout(r, 2500));
		require('node:child_process').execSync(`import -window root ${process.env.VESTIGIUM_SHOT_TS}`);
	}

	// Kotlin: a .kt file is plain text without a Kotlin extension, and still plays (needs a JDK).
	let jdk = true;
	try {
		require('node:child_process').execSync('java -version', { stdio: 'ignore' });
	} catch {
		jdk = false;
	}
	if (!jdk) return;
	const ktDoc = await vscode.workspace.openTextDocument(path.join(__dirname, 'workspace', 'two-sum.kt'));
	const ktFrom = api.events.length;
	await vscode.window.showTextDocument(ktDoc, vscode.ViewColumn.One);
	await until('the Kotlin file to load', () => vscode.window.tabGroups.all.flatMap((g) => g.tabs).some((t) => t.label === '▶ two-sum.kt'));
	await until('the first save for the Kotlin file', () => api.events.slice(ktFrom).some((e) => e.type === 'save'));
	await api.setInputs(ktDoc.uri, { nums: '[2,7,11,15]', target: '9' });
	const ktRun = api.events.length;
	// The first Kotlin run starts the compiler; Run is ignored while a run is going, so press it
	// again until the steps come.
	const ktSteps = () => api.events.slice(ktRun).filter((e) => e.type === 'step' && e.ran >= 3 && e.ran <= 7).length > 3;
	for (let tries = 0; tries < 12 && !ktSteps(); tries++) {
		await vscode.commands.executeCommand('vestigium.run');
		const end = Date.now() + 15_000;
		while (Date.now() < end && !ktSteps()) await new Promise((r) => setTimeout(r, 250));
	}
	await until('Kotlin steps on the right lines', ktSteps, 1000);
	if (process.env.VESTIGIUM_SHOT_KT) {
		await new Promise((r) => setTimeout(r, 2500));
		require('node:child_process').execSync(`import -window root ${process.env.VESTIGIUM_SHOT_KT}`);
	}
};
