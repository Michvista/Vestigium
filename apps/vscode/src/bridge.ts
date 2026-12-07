// Runs the webview's "workers" as Node worker threads. No vscode import, so it can be tested alone.
import { Worker } from 'node:worker_threads';
import { join } from 'node:path';

export type Send = (msg: unknown) => void;

export class PyBridge {
	private workers = new Map<number, Worker>();

	constructor(
		private root: string,
		private send: Send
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
			resourceLimits: { stackSizeMb: 16 }
		});
		w.on('message', (data) => this.send({ type: 'py', wid, data }));
		w.on('error', (e) => this.send({ type: 'py-error', wid, message: e.message }));
		this.workers.set(wid, w);
		return w;
	}

	kill(wid: number) {
		const w = this.workers.get(wid);
		this.workers.delete(wid);
		void w?.terminate();
	}

	dispose() {
		for (const wid of [...this.workers.keys()]) this.kill(wid);
	}
}
