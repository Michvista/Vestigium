// The player: code and inputs in, a trace out, and a position in it.
import { PythonRunner } from '../engine/runner';
import type { CodeInfo, RunOutcome, Trace } from '../model/types';
import { RunCache } from '../viz/run';
import { buildPanels, type Panel } from '../viz/choose';
import { blankSnapshot, type PlainStep, type Snapshot, type Lang } from './snapshot';

export const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 3, 4];
const STEP_MS = 800;
const MOVE_MS = 350;

export type Status = 'loading' | 'ready' | 'running' | 'restarting';

export class Player {
	// ---- the solution
	title = $state('Untitled solution');
	lang = $state<Lang>('python');
	code = $state('');
	inputs = $state<Record<string, string>>({});
	steps = $state<PlainStep[]>([]);
	prefs = $state<Record<string, string>>({});
	plainFirst = $state(false);

	// ---- the run
	info = $state<CodeInfo>({ mode: 'script', params: [] });
	trace = $state.raw<Trace | null>(null);
	outcome = $state.raw<RunOutcome | null>(null);
	/** The code the current trace was made from; editing makes the trace stale. */
	tracedCode = $state('');
	index = $state(0);
	playing = $state(false);
	speed = $state(1);
	pinned = $state<string[]>([]);
	status = $state<Status>('loading');
	running = $state(false);
	finale = $state(false);
	/** The plain-English step being linked to code lines, if any. */
	linking = $state<number | null>(null);
	reducedMotion = $state(false);

	private runner: PythonRunner | null = null;
	private cache: RunCache | null = null;
	private timer: ReturnType<typeof setTimeout> | null = null;
	private detectTimer: ReturnType<typeof setTimeout> | null = null;

	constructor() {
		if (typeof window !== 'undefined') {
			const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
			this.reducedMotion = mq.matches;
			mq.addEventListener('change', (e) => (this.reducedMotion = e.matches));
		}
	}

	attach(makeWorker: () => Worker) {
		this.runner = new PythonRunner(makeWorker);
		this.runner.onStatus = (s) => (this.status = s);
		this.runner.warm();
	}

	// ---------------------------------------------------------------- derived
	get step() {
		return this.trace?.steps[this.index];
	}
	get total() {
		return this.trace?.steps.length ?? 0;
	}
	get stale() {
		return !!this.trace && this.tracedCode !== this.code;
	}
	get moveMs() {
		return this.reducedMotion ? 0 : MOVE_MS / this.speed;
	}
	get changes() {
		return this.cache && this.trace?.steps.length ? this.cache.changesAt(this.index) : null;
	}
	get run() {
		return this.cache;
	}
	panels(): Panel[] {
		if (!this.cache || !this.trace?.steps.length) return [];
		return buildPanels(this.cache, this.index, this.prefs, this.pinned);
	}
	/** Plain-English steps linked to the line that just ran. */
	get litSteps(): number[] {
		const ran = this.step?.ran;
		if (ran == null) return [];
		return this.steps.map((s, i) => (s.lines.includes(ran) ? i : -1)).filter((i) => i >= 0);
	}
	get codeHidden() {
		return this.plainFirst && this.steps.filter((s) => s.text.trim()).length < 3;
	}

	// ---------------------------------------------------------------- solution
	load(s: Snapshot) {
		this.pause();
		this.title = s.title;
		this.lang = s.lang ?? 'python';
		this.code = s.code;
		this.inputs = { ...s.inputs };
		this.steps = s.steps.map((x) => ({ text: x.text, lines: [...x.lines] }));
		this.prefs = { ...s.prefs };
		this.plainFirst = s.plainFirst;
		this.trace = null;
		this.outcome = null;
		this.cache = null;
		this.index = 0;
		this.finale = false;
		this.linking = null;
		this.redetect();
	}

	snapshot(): Snapshot {
		return {
			title: this.title.trim() || 'Untitled solution',
			code: this.code,
			inputs: { ...this.inputs },
			steps: this.steps.filter((s) => s.text.trim()).map((s) => ({ text: s.text.trim(), lines: [...s.lines].sort((a, b) => a - b) })),
			prefs: { ...this.prefs },
			plainFirst: this.plainFirst,
			...(this.lang !== 'python' ? { lang: this.lang } : {})
		};
	}

	reset() {
		this.load(blankSnapshot());
	}

	/** Read the method signature again (debounced) so the input boxes match the code. */
	redetect() {
		if (this.detectTimer) clearTimeout(this.detectTimer);
		this.detectTimer = setTimeout(async () => {
			if (!this.runner) return;
			const info = await this.runner.detect(this.code, this.lang);
			this.info = info;
		}, 250);
	}

	// ---------------------------------------------------------------- running
	async execute() {
		if (!this.runner || this.running) return;
		this.pause();
		this.finale = false;
		this.running = true;
		const code = this.code;
		const out = await this.runner.run(code, this.inputs, 2000, this.lang);
		this.running = false;
		this.outcome = out;
		this.tracedCode = code;
		if (out.kind === 'trace') {
			this.info = out.trace.info;
			this.cache = new RunCache(out.trace);
			this.trace = out.trace;
			this.index = 0;
			if (out.trace.steps.length > 1) this.play();
		} else {
			this.trace = null;
			this.cache = null;
			this.index = 0;
		}
	}

	seek(i: number) {
		if (!this.trace) return;
		this.index = Math.max(0, Math.min(this.total - 1, Math.round(i)));
		if (this.index < this.total - 1) this.finale = false;
	}

	next() {
		this.pause();
		this.seek(this.index + 1);
		if (this.index === this.total - 1) this.reachEnd();
	}

	back() {
		this.pause();
		this.finale = false;
		this.seek(this.index - 1);
	}

	play() {
		if (!this.trace) return;
		if (this.index >= this.total - 1) this.index = 0;
		this.finale = false;
		this.playing = true;
		this.tick();
	}

	pause() {
		this.playing = false;
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
	}

	toggle() {
		if (this.playing) this.pause();
		else this.play();
	}

	private tick() {
		if (this.timer) clearTimeout(this.timer);
		this.timer = setTimeout(() => {
			if (!this.playing) return;
			if (this.index >= this.total - 1) {
				this.playing = false;
				this.reachEnd();
				return;
			}
			this.index += 1;
			this.tick();
		}, STEP_MS / this.speed);
	}

	/** At the end: pause briefly, then the finale. Reduced motion shows it at once. */
	private reachEnd() {
		if (this.timer) clearTimeout(this.timer);
		if (this.reducedMotion) {
			this.finale = true;
			return;
		}
		this.timer = setTimeout(() => (this.finale = true), 700);
	}

	// ---------------------------------------------------------------- plain English
	addStep(text = '') {
		this.steps.push({ text, lines: [] });
		this.linking = this.steps.length - 1;
	}
	removeStep(i: number) {
		this.steps.splice(i, 1);
		if (this.linking === i) this.linking = null;
	}
	toggleLine(line: number) {
		if (this.linking === null) return;
		const s = this.steps[this.linking];
		if (!s) return;
		s.lines = s.lines.includes(line) ? s.lines.filter((l) => l !== line) : [...s.lines, line].sort((a, b) => a - b);
	}

	// ---------------------------------------------------------------- pictures
	setPref(key: string, plugin: string) {
		this.prefs = { ...this.prefs, [key]: plugin };
	}
	togglePin(key: string) {
		this.pinned = this.pinned.includes(key) ? this.pinned.filter((k) => k !== key) : [...this.pinned, key];
	}

	/** Up to 24 steps with the biggest changes, in order. */
	filmstrip(): number[] {
		if (!this.cache || !this.trace) return [];
		const scored = this.trace.steps
			.map((_, i) => {
				const ch = this.cache!.changesAt(i);
				// structure changes matter most; a bare variable change least
				return { i, s: ch.score + ch.touched.size * 2 + (ch.uses.size ? 2 : 0) };
			})
			.filter((x) => x.s > 0);
		// Meaningful steps first: if there are enough of them, the small ones are left out.
		const big = scored.filter((x) => x.s >= 3);
		const pool = big.length >= 6 ? big : scored;
		return pool
			.sort((a, b) => b.s - a.s || a.i - b.i)
			.slice(0, 24)
			.map((x) => x.i)
			.sort((a, b) => a - b);
	}
}
