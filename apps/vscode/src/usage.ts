// Anonymous usage counts: how many people use the extension, not what they do with it.
// Each install adds 1 to a few public counters (abacus.jasoncameron.dev), at most once each:
//   installs                 the first time someone opens the player
//   active-YYYY-MM           once a month, per install, while it's used
//   lang-python|typescript|kotlin   the first time an install plays a file in that language
// Nothing else is sent: no code, no file names, no IDs. It is off when VS Code's telemetry is off
// or the setting vestigium.usageCounts is false. Failures are ignored.
import * as vscode from 'vscode';

const BASE = 'https://abacus.jasoncameron.dev/hit/vestigium';

function enabled() {
	return vscode.env.isTelemetryEnabled && vscode.workspace.getConfiguration('vestigium').get<boolean>('usageCounts', true);
}

async function hit(ctx: vscode.ExtensionContext, flag: string, counter: string) {
	if (!enabled() || ctx.globalState.get(flag)) return;
	await ctx.globalState.update(flag, true); // count once, even if the request is lost
	try {
		await fetch(`${BASE}/${counter}`, { signal: AbortSignal.timeout(5000) });
	} catch {
		// offline or the counter is down: not worth bothering anyone about
	}
}

/** The player opened: count the install, and this month's use. */
export function countUse(ctx: vscode.ExtensionContext) {
	const month = new Date().toISOString().slice(0, 7);
	void hit(ctx, 'vestigium.counted.install', 'installs');
	void hit(ctx, `vestigium.counted.${month}`, `active-${month}`);
}

/** A file in this language was played for the first time on this install. */
export function countLanguage(ctx: vscode.ExtensionContext, lang: string) {
	void hit(ctx, `vestigium.counted.lang.${lang}`, `lang-${lang}`);
}
