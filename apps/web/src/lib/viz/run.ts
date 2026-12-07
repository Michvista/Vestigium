import { computeChanges, type Changes } from '../model/diff';
import { findSubjects, type Subject } from '../model/subjects';
import type { Trace } from '../model/types';

/** Run-wide memo: per-step changes and subjects, plus any layout a plugin wants to keep. */
export class RunCache {
	private changes = new Map<number, Changes>();
	private subjects = new Map<number, Subject[]>();
	private memo = new Map<string, unknown>();

	constructor(public trace: Trace) {}

	changesAt(i: number): Changes {
		let c = this.changes.get(i);
		if (!c) {
			c = computeChanges(this.trace.steps, i, this.trace.analysis);
			this.changes.set(i, c);
		}
		return c;
	}

	subjectsAt(i: number): Subject[] {
		let s = this.subjects.get(i);
		if (!s) {
			s = findSubjects(this.trace.steps[i], this.trace.analysis);
			this.subjects.set(i, s);
		}
		return s;
	}

	/** Compute once per run. */
	once<T>(key: string, make: () => T): T {
		if (!this.memo.has(key)) this.memo.set(key, make());
		return this.memo.get(key) as T;
	}
}
