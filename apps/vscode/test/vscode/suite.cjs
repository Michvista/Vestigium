// Runs inside a real VS Code (see run.mjs): open a Python file, visualize it, check it plays.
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
	throw new Error(`timed out waiting for ${what}`);
};

exports.run = async () => {
	const ext = vscode.extensions.getExtension('vestigium.vestigium');
	assert.ok(ext, 'extension is installed');
	const api = await ext.activate();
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
};
