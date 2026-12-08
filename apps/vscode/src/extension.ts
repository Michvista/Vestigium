import * as vscode from 'vscode';
import { basename } from 'node:path';
import { PyBridge } from './bridge';
import { countLanguage, countUse } from './usage';

interface Snapshot {
	title: string;
	code: string;
	inputs: Record<string, string>;
	steps: { text: string; lines: number[] }[];
	prefs: Record<string, string>;
	plainFirst: boolean;
	lang?: Lang;
}

type Lang = 'python' | 'typescript' | 'kotlin';
/** The languages the player can run: VS Code's language id -> the runner's. */
const LANGS: Record<string, Lang> = { python: 'python', typescript: 'typescript', javascript: 'typescript', kotlin: 'kotlin' };
/** Without a Kotlin extension installed, VS Code calls a .kt file plain text: go by its name. */
const langOf = (doc: vscode.TextDocument): Lang | undefined => LANGS[doc.languageId] ?? (/\.kt$/i.test(doc.fileName) ? 'kotlin' : undefined);
const supported = (doc: vscode.TextDocument) => langOf(doc) !== undefined;
type Extras = Omit<Snapshot, 'code'>;

const VIEW = 'vestigium.player';
const key = (uri: vscode.Uri) => `vestigium:file:${uri.toString()}`;

/** What the webview has reported, for the extension's own tests. */
export interface TestApi {
	events: { type: string; ran?: number | null; error?: number | null }[];
	/** Set a file's saved inputs, as typing them into the player would. */
	setInputs(uri: vscode.Uri, inputs: Record<string, string>): Thenable<void>;
}
const testApi: TestApi = { events: [], setInputs: () => Promise.resolve() };

export function activate(ctx: vscode.ExtensionContext): TestApi {
	let player: Player | undefined;
	testApi.setInputs = (uri, inputs) => {
		const x = ctx.globalState.get<Extras>(key(uri));
		return ctx.globalState.update(key(uri), { title: x?.title ?? '', steps: [], prefs: {}, plainFirst: false, ...x, inputs });
	};

	const open = (uri?: vscode.Uri) => {
		const doc = uri ? vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString()) : vscode.window.activeTextEditor?.document;
		const target = doc ?? vscode.window.activeTextEditor?.document;
		if (!target || !supported(target)) {
			void vscode.window.showInformationMessage('Vestigium: open a Python, TypeScript or Kotlin file first, then run "Vestigium: Visualize".');
			return;
		}
		countUse(ctx);
		if (player) player.show(target);
		else {
			player = new Player(ctx, target);
			player.onDispose(() => (player = undefined));
		}
	};

	ctx.subscriptions.push(
		vscode.commands.registerCommand('vestigium.open', open),
		vscode.commands.registerCommand('vestigium.run', () => {
			if (!player) return open();
			void player.load(true);
		}),
		vscode.window.onDidChangeActiveTextEditor((ed) => {
			if (ed && supported(ed.document) && player) player.follow(ed.document);
		}),
		vscode.workspace.onDidSaveTextDocument((doc) => player?.saved(doc)),
		{ dispose: () => player?.dispose() }
	);
	return testApi;
}

export function deactivate() {}

class Player {
	private panel: vscode.WebviewPanel;
	private bridge: PyBridge;
	private doc: vscode.TextDocument;
	private disposeFns: (() => void)[] = [];
	private ran: vscode.TextEditorDecorationType;
	private next: vscode.TextEditorDecorationType;
	private err: vscode.TextEditorDecorationType;

	constructor(
		private ctx: vscode.ExtensionContext,
		doc: vscode.TextDocument
	) {
		this.doc = doc;
		this.ran = vscode.window.createTextEditorDecorationType({
			backgroundColor: 'rgba(255, 181, 71, 0.16)',
			isWholeLine: true,
			overviewRulerColor: 'rgba(255, 181, 71, 0.9)',
			overviewRulerLane: vscode.OverviewRulerLane.Left,
			gutterIconPath: vscode.Uri.joinPath(this.ctx.extensionUri, 'images', 'ran.svg'),
			gutterIconSize: '80%'
		});
		this.next = vscode.window.createTextEditorDecorationType({
			isWholeLine: true,
			border: '1px dashed rgba(255, 181, 71, 0.45)'
		});
		this.err = vscode.window.createTextEditorDecorationType({
			backgroundColor: 'rgba(255, 107, 107, 0.18)',
			isWholeLine: true,
			overviewRulerColor: '#ff6b6b',
			gutterIconPath: vscode.Uri.joinPath(this.ctx.extensionUri, 'images', 'error.svg'),
			gutterIconSize: '80%'
		});
		const media = vscode.Uri.joinPath(ctx.extensionUri, 'media');
		this.panel = vscode.window.createWebviewPanel(VIEW, this.title(), { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, {
			enableScripts: true,
			retainContextWhenHidden: true,
			localResourceRoots: [media]
		});
		this.panel.iconPath = vscode.Uri.joinPath(ctx.extensionUri, 'icon.png');
		let status: vscode.Disposable | undefined;
		this.bridge = new PyBridge(ctx.extensionUri.fsPath, (m) => void this.panel.webview.postMessage(m), {
			storage: ctx.globalStorageUri.fsPath,
			javaHome: vscode.workspace.getConfiguration('vestigium').get<string>('javaHome') || undefined,
			onStatus: (text) => {
				status?.dispose();
				status = text ? vscode.window.setStatusBarMessage(`$(sync~spin) Vestigium: ${text}`) : undefined;
			}
		});
		this.disposeFns.push(() => status?.dispose());
		this.panel.webview.html = html(this.panel.webview, media);
		this.panel.webview.onDidReceiveMessage((m) => this.onMessage(m));
		this.panel.onDidDispose(() => this.dispose());
	}

	onDispose(fn: () => void) {
		this.disposeFns.push(fn);
	}

	show(doc: vscode.TextDocument) {
		this.panel.reveal(vscode.ViewColumn.Beside, true);
		if (doc !== this.doc) this.follow(doc);
		else void this.load(true);
	}

	/** Switch to another Python file. */
	follow(doc: vscode.TextDocument) {
		if (doc === this.doc) return;
		this.clearMarks();
		this.doc = doc;
		this.panel.title = this.title();
		void this.load(this.extras() !== undefined);
	}

	saved(doc: vscode.TextDocument) {
		if (doc === this.doc) void this.load(true);
	}

	private title() {
		return `▶ ${basename(this.doc.fileName)}`;
	}

	private extras(): Extras | undefined {
		return this.ctx.globalState.get<Extras>(key(this.doc.uri));
	}

	/** Send the file to the player. A new file waits for its inputs before running. */
	async load(run: boolean) {
		const x = this.extras();
		const snapshot: Snapshot = {
			title: x?.title ?? basename(this.doc.fileName).replace(/\.[^.]+$/, ''),
			code: this.doc.getText(),
			inputs: x?.inputs ?? {},
			steps: x?.steps ?? [],
			prefs: x?.prefs ?? {},
			plainFirst: x?.plainFirst ?? false,
			lang: langOf(this.doc)
		};
		if (run && snapshot.lang) countLanguage(this.ctx, snapshot.lang);
		await this.panel.webview.postMessage({ type: 'load', snapshot, run });
	}

	private onMessage(m: { type: string; snapshot?: Snapshot; ran?: number | null; next?: number | null; error?: number | null }) {
		if (this.bridge.handle(m as never)) return;
		testApi.events.push({ type: m.type, ran: m.ran, error: m.error });
		if (testApi.events.length > 500) testApi.events.splice(0, 250);
		if (m.type === 'ready') void this.load(this.extras() !== undefined);
		else if (m.type === 'save' && m.snapshot) {
			// The file is the source of truth for the code; keep everything else per file.
			const { code: _code, lang: _lang, ...extras } = m.snapshot;
			void this.ctx.globalState.update(key(this.doc.uri), extras);
		} else if (m.type === 'step') this.mark(m.ran ?? null, m.next ?? null, m.error ?? null);
	}

	private editors() {
		return vscode.window.visibleTextEditors.filter((e) => e.document === this.doc);
	}

	/** Mirror the player's arrow in the real editor. */
	private mark(ran: number | null, next: number | null, error: number | null) {
		const n = this.doc.lineCount;
		const at = (line: number | null) => (line && line <= n ? [this.doc.lineAt(line - 1).range] : []);
		for (const ed of this.editors()) {
			ed.setDecorations(this.ran, error ? [] : at(ran));
			ed.setDecorations(this.next, error || next === ran ? [] : at(next));
			ed.setDecorations(this.err, at(error));
			const focus = error ?? ran;
			if (focus && focus <= n) ed.revealRange(this.doc.lineAt(focus - 1).range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
		}
	}

	private clearMarks() {
		for (const ed of this.editors()) for (const d of [this.ran, this.next, this.err]) ed.setDecorations(d, []);
	}

	dispose() {
		this.clearMarks();
		this.bridge.dispose();
		for (const d of [this.ran, this.next, this.err]) d.dispose();
		this.panel.dispose();
		for (const fn of this.disposeFns.splice(0)) fn();
	}
}

function html(webview: vscode.Webview, media: vscode.Uri) {
	const nonce = Array.from({ length: 32 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
	const base = webview.asWebviewUri(media).toString();
	const csp = [
		"default-src 'none'",
		`img-src ${webview.cspSource} data:`,
		`style-src ${webview.cspSource} 'unsafe-inline'`,
		`font-src ${webview.cspSource}`,
		`script-src 'nonce-${nonce}'`
	].join('; ');
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<link rel="stylesheet" href="${base}/style.css" />
<style>body { padding: 0; }</style>
</head>
<body>
<div id="app"></div>
<script type="module" nonce="${nonce}" src="${base}/main.js"></script>
</body>
</html>`;
}
