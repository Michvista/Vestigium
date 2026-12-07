// Runs the webview's "workers" as Node worker threads. No vscode import, so it can be tested alone.
import { Worker } from 'node:worker_threads';
import { join } from 'node:path';

export type Send = (msg: unknown) => void;

export interface BridgeOptions {
	/** Where Kotlin keeps its compiler and compiled runs (the extension's global storage). */
	storage?: string;
	/** A JDK to use for Kotlin instead of JAVA_HOME / PATH. */
	javaHome?: string;
	/** Long first-time work (downloading the Kotlin compiler); null when it is over. */
	onStatus?: (text: string | null) => void;
}

export class PyBridge {
	private workers = new Map<number, Worker>();

	constructor(
		private root: string,
		private send: Send,
		private opts: BridgeOptions = {}
	) {}

	/** Handle a message from the webview. Returns true if it was a Python message. */
	handle(m: { type: string; wid?: number; msg?: unknown }): boolean {
		if (m.type === 'py-start' && m.wid !== undefined) {
			this.start(m.wid);
			return true;
		}
		if (m.type === 'py' && m.wid !== undefined) {
			(this.workers.get(m.wid) ?? this.start(m.wid)).postMessage(m.msg);
			return true;
		}
		if (m.type === 'py-kill' && m.wid !== undefined) {
			this.kill(m.wid);
			return true;
		}
		return false;
	}

	private start(wid: number) {
		const existing = this.workers.get(wid);
		if (existing) return existing;
		const w = new Worker(join(this.root, 'worker', 'pyworker.mjs'), {
			// Deep recursion in Python needs more stack than the default.
			resourceLimits: { stackSizeMb: 16 },
			workerData: { storage: this.opts.storage ?? join(this.root, '.storage'), javaHome: this.opts.javaHome }
		});
		w.on('message', (data) => {
			if (data?.type === 'status') return this.opts.onStatus?.(data.text ?? null);
			if (data?.type === 'started' || data?.type === 'result' || data?.type === 'crash') this.opts.onStatus?.(null);
			this.send({ type: 'py', wid, data });
		});
		w.on('error', (e) => this.send({ type: 'py-error', wid, message: e.message }));
		this.workers.set(wid, w);
		return w;
	}

	kill(wid: number) {
		const w = this.workers.get(wid);
		this.workers.delete(wid);
		this.opts.onStatus?.(null);
		// Kotlin runs in child processes: ask the worker to stop them before it goes
		w?.postMessage({ type: 'stop' });
		void w?.terminate();
	}

	dispose() {
		for (const wid of [...this.workers.keys()]) this.kill(wid);
	}
}
