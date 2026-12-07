// The page side of the Python worker: start it, run code, and kill it after 10 seconds of running.
import type { CodeInfo, RunOutcome, Trace } from '../model/types';
import type { Lang } from '../store/snapshot';

export const RUN_LIMIT_MS = 10_000;

type Pending = { resolve: (o: RunOutcome) => void; timer?: ReturnType<typeof setTimeout> };

export class PythonRunner {
	private worker: Worker | null = null;
	private nextId = 1;
	private pending = new Map<number, Pending>();
	private detectWaits = new Map<number, (i: CodeInfo) => void>();
	private loaded: Promise<void> | null = null;
	onStatus: (s: 'loading' | 'ready' | 'running' | 'restarting') => void = () => {};

	constructor(private makeWorker: () => Worker) {}

	private spawn() {
		const w = this.makeWorker();
		w.onmessage = (e) => this.onMessage(e.data);
		w.onerror = (e) => {
			for (const [id, p] of this.pending) {
				clearTimeout(p.timer);
				p.resolve({ kind: 'crash', msg: e.message || 'the Python worker stopped' });
				this.pending.delete(id);
			}
		};
		this.worker = w;
		this.onStatus('loading');
		this.loaded = new Promise((resolve) => {
			const onReady = (e: MessageEvent) => {
				if (e.data?.type === 'ready') {
					w.removeEventListener('message', onReady);
					this.onStatus('ready');
					resolve();
				}
			};
			w.addEventListener('message', onReady);
		});
		w.postMessage({ type: 'load' });
	}

	/** Start Pyodide early so the first run is quick. */
	warm() {
		if (!this.worker) this.spawn();
		return this.loaded!;
	}

	private onMessage(m: { type: string; id: number; out?: Record<string, unknown>; msg?: string; info?: CodeInfo }) {
		if (m.type === 'detected') {
			this.detectWaits.get(m.id)?.(m.info!);
			this.detectWaits.delete(m.id);
			return;
		}
		const p = this.pending.get(m.id);
		if (!p) return;
		if (m.type === 'started') {
			this.onStatus('running');
			p.timer = setTimeout(() => this.kill(m.id), RUN_LIMIT_MS);
			return;
		}
		clearTimeout(p.timer);
		this.pending.delete(m.id);
		this.onStatus('ready');
		if (m.type === 'crash') return p.resolve({ kind: 'crash', msg: m.msg ?? 'unknown error' });
		const out = m.out!;
		if (out.syntaxError) {
			const s = out.syntaxError as { line: number; col: number; msg: string };
			return p.resolve({ kind: 'syntax', ...s });
		}
		if (out.inputError) {
			const s = out.inputError as { param: string; msg: string };
			return p.resolve({ kind: 'input', ...s });
		}
		p.resolve({ kind: 'trace', trace: out as unknown as Trace });
	}

	/** A loop that swallows the step limit (a bare except:) can only be stopped by killing the worker. */
	private kill(id: number) {
		const p = this.pending.get(id);
		this.pending.delete(id);
		this.worker?.terminate();
		this.worker = null;
		this.onStatus('restarting');
		p?.resolve({ kind: 'timeout' });
		this.spawn();
	}

	async detect(source: string, lang: Lang = 'python'): Promise<CodeInfo> {
		await this.warm();
		const id = this.nextId++;
		return new Promise((resolve) => {
			this.detectWaits.set(id, resolve);
			this.worker!.postMessage({ type: 'detect', id, source, lang });
		});
	}

	async run(source: string, inputs: Record<string, string>, maxSteps = 2000, lang: Lang = 'python'): Promise<RunOutcome> {
		await this.warm();
		const id = this.nextId++;
		return new Promise((resolve) => {
			this.pending.set(id, { resolve });
			this.worker!.postMessage({ type: 'run', id, source, inputs: JSON.parse(JSON.stringify(inputs)), maxSteps, lang });
		});
	}
}
