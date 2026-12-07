// Entry for the VS Code webview: the same Studio, with the extension as its host.
// Python runs in the extension (Node, worker_threads); this side only draws.
import { mount } from 'svelte';
import '../app.css';
import Studio from '../lib/components/Studio.svelte';
import type { Host } from '../lib/host';
import type { Snapshot } from '../lib/store/snapshot';
import { useBundledExamples } from '../lib/store/examples';

interface VsCodeApi {
	postMessage(msg: unknown): void;
}
declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();
useBundledExamples();

type Listener = (e: { data: unknown }) => void;

/** Looks like a Worker to PythonRunner; the extension runs the real one. */
class HostWorker {
	private static next = 1;
	static live = new Map<number, HostWorker>();
	readonly id = HostWorker.next++;
	onmessage: Listener | null = null;
	onerror: ((e: { message: string }) => void) | null = null;
	private listeners = new Set<Listener>();

	constructor() {
		HostWorker.live.set(this.id, this);
		vscode.postMessage({ type: 'py-start', wid: this.id });
	}
	postMessage(msg: unknown) {
		vscode.postMessage({ type: 'py', wid: this.id, msg });
	}
	terminate() {
		HostWorker.live.delete(this.id);
		vscode.postMessage({ type: 'py-kill', wid: this.id });
	}
	addEventListener(_: 'message', fn: Listener) {
		this.listeners.add(fn);
	}
	removeEventListener(_: 'message', fn: Listener) {
		this.listeners.delete(fn);
	}
	deliver(data: unknown) {
		const e = { data };
		this.onmessage?.(e);
		for (const fn of [...this.listeners]) fn(e);
	}
}

let onLoad: (snap: Snapshot, run: boolean) => void = () => {};

window.addEventListener('message', (e: MessageEvent) => {
	const m = e.data as { type: string; wid?: number; data?: unknown; message?: string; snapshot?: Snapshot; run?: boolean };
	if (m.type === 'py') HostWorker.live.get(m.wid!)?.deliver(m.data);
	else if (m.type === 'py-error') HostWorker.live.get(m.wid!)?.onerror?.({ message: m.message ?? 'Python stopped' });
	else if (m.type === 'load') onLoad(m.snapshot!, m.run ?? true);
});

const host: Host = {
	makeWorker: () => new HostWorker() as unknown as Worker,
	connect(load) {
		onLoad = load;
		vscode.postMessage({ type: 'ready' });
	},
	reload: () => vscode.postMessage({ type: 'ready' }),
	save: (snapshot) => vscode.postMessage({ type: 'save', snapshot }),
	step: (mark) => vscode.postMessage({ type: 'step', ...mark })
};

mount(Studio, { target: document.getElementById('app')!, props: { host } });
