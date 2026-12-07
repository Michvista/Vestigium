// "What changed": compare a step with the one before it and fill a template. Plain code, no AI.
import type { Analysis, HeapNode, Step, Val } from './types';
import { evalIndex, evalR, isRef, isSelf, keyOf, lookupIn, node, nodeLabel, num, show, topFrame, visibleVars } from './state';

export interface Changes {
	/** The sentence shown under the picture. */
	sentence: string;
	/** Variables whose value changed. */
	vars: Set<string>;
	/** Cells that changed: ref -> positions (list index as number, dict key as keyOf string, field name). */
	cells: Map<string, Set<number | string>>;
	/** Cells read on the line that ran, worked out from the state before it ran. */
	reads: Map<string, Set<number | string>>;
	/** Lookups on the line that ran: ref -> key -> hit or miss. */
	lookups: Map<string, Map<string, boolean>>;
	/** DP arrows: ref -> [from, to] pairs of positions. */
	uses: Map<string, { from: (number | string)[]; to: number | string }[]>;
	/** Objects that changed in any way; used to order the pictures. */
	touched: Set<string>;
	/** How much changed; used to pick filmstrip frames. */
	score: number;
	kind: 'call' | 'return' | 'error' | 'cond' | 'change' | 'print' | 'none' | 'start';
}

const add = <K, V>(m: Map<K, Set<V>>, k: K, v: V) => {
	let s = m.get(k);
	if (!s) m.set(k, (s = new Set()));
	s.add(v);
};

const code = (s: string) => `\`${s}\``;

/** A variable used as an index into a list or string (not a dict key). */
function isPointer(a: Analysis, name: string, vars?: Record<string, Val>, step?: Step) {
	for (const [c, vs] of Object.entries(a.indexVars)) {
		if (!vs.includes(name)) continue;
		if (!vars || !step) return true;
		const cv = vars[c];
		if (!cv) return true;
		if (!isRef(cv)) return typeof cv.v === 'string';
		const n = step.heap[cv.ref];
		if (!n || n.items) return true;
	}
	for (const ps of Object.values(a.gridVars)) for (const p of ps) if (p.includes(name)) return true;
	return a.mids.some((m) => m.mid === name || m.lo === name || m.hi === name);
}

function describeArgs(step: Step, vars: Record<string, Val>, params?: string[]): string {
	const entries = Object.entries(vars).filter(([k]) => !isSelf(k) && (!params || params.includes(k)));
	if (!entries.length) return '';
	const [k, v] = entries[0];
	const n = node(step, v);
	if (n?.fields) return ` on node ${nodeLabel(step, (v as { ref: string }).ref)}`;
	const parts = entries.slice(0, 3).map(([a, b]) => `${a}=${show(step, b)}`);
	return ` with ${parts.join(', ')}`.slice(0, 80) || ` on ${k}`;
}

function listDiff(name: string, a: HeapNode, b: HeapNode, prev: Step, step: Step): { text: string; cells: (number | string)[] } | null {
	const x = a.items ?? [];
	const y = b.items ?? [];
	const kx = x.map((v) => keyOf(prev, v));
	const ky = y.map((v) => keyOf(step, v));
	const isSet = b.type === 'set' || b.type === 'frozenset';
	if (isSet) {
		const added = ky.filter((k) => !kx.includes(k));
		const removed = kx.filter((k) => !ky.includes(k));
		if (added.length === 1 && !removed.length) {
			const i = ky.indexOf(added[0]);
			return { text: `${code(name)} now holds ${show(step, y[i])}`, cells: [added[0]] };
		}
		if (removed.length === 1 && !added.length) {
			return { text: `${code(name)} let go of ${show(prev, x[kx.indexOf(removed[0])])}`, cells: [] };
		}
		if (added.length || removed.length) return { text: `${code(name)} now has ${b.size} items`, cells: added };
		return null;
	}
	if (ky.length === kx.length + 1) {
		if (ky.slice(0, -1).join('|') === kx.join('|'))
			return { text: `added ${show(step, y[y.length - 1])} to the end of ${code(name)}`, cells: [y.length - 1] };
		if (ky.slice(1).join('|') === kx.join('|'))
			return { text: `added ${show(step, y[0])} to the front of ${code(name)}`, cells: [0] };
	}
	if (ky.length === kx.length - 1) {
		if (kx.slice(0, -1).join('|') === ky.join('|'))
			return { text: `took ${show(prev, x[x.length - 1])} off the end of ${code(name)}`, cells: [] };
		if (kx.slice(1).join('|') === ky.join('|'))
			return { text: `took ${show(prev, x[0])} off the front of ${code(name)}`, cells: [] };
	}
	if (kx.length === ky.length) {
		const diff: number[] = [];
		for (let i = 0; i < kx.length; i++) if (kx[i] !== ky[i]) diff.push(i);
		if (!diff.length) return null;
		if (diff.length === 2 && kx[diff[0]] === ky[diff[1]] && kx[diff[1]] === ky[diff[0]])
			return { text: `swapped positions ${diff[0]} and ${diff[1]} in ${code(name)}`, cells: diff };
		if (diff.length === 1) {
			const i = diff[0];
			return { text: `position ${i} of ${code(name)} changed from ${show(prev, x[i])} to ${show(step, y[i])}`, cells: diff };
		}
		return { text: `${diff.length} positions changed in ${code(name)}`, cells: diff };
	}
	if (ky.length > kx.length) return { text: `${code(name)} grew to ${b.size} items`, cells: [] };
	return { text: `${code(name)} shrank to ${b.size} items`, cells: [] };
}

function dictDiff(name: string, a: HeapNode, b: HeapNode, prev: Step, step: Step, step2vars: Record<string, Val>, analysis: Analysis) {
	const before = new Map((a.entries ?? []).map(([k, v]) => [keyOf(prev, k), v]));
	const after = new Map((b.entries ?? []).map(([k, v]) => [keyOf(step, k), { k, v }]));
	const changed: string[] = [];
	let text = '';
	for (const [k, { k: kv, v }] of after) {
		const old = before.get(k);
		if (old === undefined) {
			changed.push(k);
			if (!text) {
				const valText = show(step, v);
				const isIndex = typeof num(v) === 'number' && Object.entries(step2vars).some(([n, x]) => (isPointer(analysis, n, step2vars, step) || /^(i|j|k|idx|index|pos)$/.test(n)) && num(x) === num(v));
				text = isIndex
					? `${code(name)} now remembers ${show(step, kv)} at index ${valText}`
					: `${code(name)} now remembers ${show(step, kv)} → ${valText}`;
			}
		} else if (keyOf(prev, old) !== keyOf(step, v) || (isRef(v) && isRef(old) && v.ref === old.ref && changedNode(prev, step, v.ref))) {
			changed.push(k);
			if (!text) text = `${code(`${name}[${show(step, kv)}]`)} is now ${show(step, v)}`;
		}
	}
	for (const [k] of before) {
		if (!after.has(k)) {
			changed.push(k);
			if (!text) text = `${code(name)} forgot ${k.replace(/^"|"$/g, '')}`;
		}
	}
	return changed.length ? { text, cells: changed } : null;
}

function changedNode(prev: Step, step: Step, ref: string): boolean {
	const a = prev.heap[ref];
	const b = step.heap[ref];
	if (!a || !b) return !!a !== !!b;
	return sig(prev, a) !== sig(step, b);
}

function sig(step: Step, n: HeapNode): string {
	if (n.items) return n.items.map((v) => keyOf(step, v)).join('|') + '#' + n.size;
	if (n.entries) return n.entries.map(([k, v]) => keyOf(step, k) + ':' + keyOf(step, v)).join('|') + '#' + n.size;
	if (n.fields) return Object.entries(n.fields).map(([k, v]) => k + '=' + keyOf(step, v)).join('|');
	return n.repr ?? '';
}

/** The frame in `prev` that holds the state before the line `step.ran` ran. */
export function beforeState(steps: Step[], i: number): Step | undefined {
	return i > 0 ? steps[i - 1] : undefined;
}

export function computeChanges(steps: Step[], i: number, analysis: Analysis): Changes {
	const step = steps[i];
	const prev = beforeState(steps, i);
	const ch: Changes = {
		sentence: '',
		vars: new Set(),
		cells: new Map(),
		reads: new Map(),
		lookups: new Map(),
		uses: new Map(),
		touched: new Set(),
		score: 0,
		kind: 'none'
	};
	const sentences: string[] = [];
	const top = topFrame(step);

	if (!prev) {
		ch.sentence = 'starting';
		ch.kind = 'start';
		return ch;
	}

	// ------------------------------------------------ reads, lookups and DP uses on the line that ran
	if (step.ran != null && prev.stack.length) {
		const info = analysis.lines[String(step.ran)];
		const look = lookupIn(prev);
		if (info) {
			for (const s of info.subs) {
				const c = evalR(prev, s.c, look);
				if (!isRef(c)) continue;
				const idx = evalIndex(prev, s.i, look);
				if (idx === undefined) continue;
				if (!s.store) add(ch.reads, c.ref, idx);
				const n = prev.heap[c.ref];
				if (n?.entries && !s.store) {
					const hit = n.entries.some(([k]) => keyOf(prev, k) === String(typeof idx === 'number' ? JSON.stringify(idx) : idx));
					let m = ch.lookups.get(c.ref);
					if (!m) ch.lookups.set(c.ref, (m = new Map()));
					m.set(typeof idx === 'number' ? JSON.stringify(idx) : idx, hit);
				}
			}
			for (const l of info.lookups) {
				const c = evalR(prev, l.c, look);
				if (!isRef(c)) continue;
				const kv = evalR(prev, l.k, look);
				if (!kv) continue;
				const key = keyOf(prev, kv);
				const n = prev.heap[c.ref];
				const pool = n?.entries ? n.entries.map(([k]) => keyOf(prev, k)) : (n?.items ?? []).map((x) => keyOf(prev, x));
				let m = ch.lookups.get(c.ref);
				if (!m) ch.lookups.set(c.ref, (m = new Map()));
				m.set(key, pool.includes(key));
			}
			// DP: one statement reads and writes the same table; draw arrows from the cells it used.
			for (const name of info.dp) {
				const tableVal = look(name.includes('.') ? name : name);
				if (!isRef(tableVal)) continue;
				const writes = info.subs.filter((s) => s.store && rootName(s.c) === name);
				const reads = info.subs.filter((s) => !s.store && rootName(s.c) === name);
				for (const w of writes) {
					const to = cellPath(prev, w, look);
					if (to === undefined) continue;
					const from = reads.map((r) => cellPath(prev, r, look)).filter((x): x is number | string => x !== undefined && x !== to);
					const list = ch.uses.get(tableVal.ref) ?? [];
					list.push({ from: [...new Set(from)], to });
					ch.uses.set(tableVal.ref, list);
				}
			}
		}
	}

	// ------------------------------------------------ calls and returns
	const isClassBody = (fn: string) => /^[A-Z]/.test(fn) && !analysis.funcs.includes(fn);
	if (step.stack.length > prev.stack.length && top) {
		sentences.push(isClassBody(top.fn) ? `defining class ${code(top.fn)}` : `calling ${code(top.fn)}${describeArgs(step, top.vars, analysis.params?.[top.fn])}`);
		ch.kind = 'call';
		if (!isClassBody(top.fn)) ch.score += 2;
	}
	if (step.event === 'return' && top) {
		const v = step.value;
		if (top.fn === '<module>') sentences.push('the program finished');
		else if (isClassBody(top.fn)) sentences.push(`class ${code(top.fn)} is ready`);
		else sentences.push(`${code(top.fn)} gave back ${v ? show(step, v) : 'None'}`);
		ch.kind = 'return';
		if (!isClassBody(top.fn) && top.fn !== '<module>') ch.score += 2;
		if (isRef(v)) ch.touched.add(v.ref);
	}
	if (step.event === 'exception' && step.error) {
		sentences.push(`raised ${step.error}`);
		ch.kind = 'error';
		ch.score += 3;
	}

	// ------------------------------------------------ the heap
	const sameFrame = step.stack.length === prev.stack.length;
	const vars = visibleVars(step);
	const oldVars = visibleVars(prev);
	const names = new Map<string, string>();
	for (const [k, v] of Object.entries(vars)) if (isRef(v) && !names.has(v.ref)) names.set(v.ref, k);
	for (const [k, v] of Object.entries(oldVars)) if (isRef(v) && !names.has(v.ref)) names.set(v.ref, k);

	const heapTexts: string[] = [];
	for (const [ref, b] of Object.entries(step.heap)) {
		const a = prev.heap[ref];
		if (!a) continue;
		if (sig(prev, a) === sig(step, b)) continue;
		ch.touched.add(ref);
		const name = names.get(ref) ?? (b.fields ? `node ${nodeLabel(step, ref)}` : 'a list');
		let r: { text: string; cells: (number | string)[] } | null = null;
		if (b.items && a.items) r = listDiff(name, a, b, prev, step);
		else if (b.entries && a.entries) r = dictDiff(name, a, b, prev, step, vars, analysis);
		else if (b.fields && a.fields) {
			const changed = Object.keys(b.fields).filter((f) => keyOf(prev, a.fields![f]) !== keyOf(step, b.fields![f]));
			if (changed.length) {
				const f = changed[0];
				const v = b.fields[f];
				const who = names.get(ref) && !b.fields.val ? code(names.get(ref)!) : `node ${nodeLabel(step, ref)}`;
				const text = isRef(v) || v.v === null
					? `${who}'s ${code(f)} now points to ${isRef(v) ? (step.heap[v.ref]?.fields ? 'node ' + nodeLabel(step, v.ref) : show(step, v)) : 'nothing'}`
					: `${who}'s ${code(f)} is now ${show(step, v)}`;
				r = { text, cells: changed };
			}
		}
		if (r) {
			for (const c of r.cells) add(ch.cells, ref, c);
			heapTexts.push(r.text);
			ch.score += Math.max(1, r.cells.length);
		}
	}

	// ------------------------------------------------ variables (same frame only)
	const varTexts: string[] = [];
	if (sameFrame && top) {
		const before = visibleVars(prev);
		for (const [k, v] of Object.entries(vars)) {
			const o = before[k];
			const same = o !== undefined && (isRef(v) && isRef(o) ? v.ref === o.ref : keyOf(step, v) === keyOf(prev, o));
			if (same || isSelf(k)) continue;
			ch.vars.add(k);
			ch.score += 1;
			if (isRef(v)) {
				const n = step.heap[v.ref];
				if (n?.fields) varTexts.push(`${code(k)} now points to node ${nodeLabel(step, v.ref)}`);
				else if (o === undefined) varTexts.push(`${code(k)} is a new ${n?.type ?? 'value'} ${show(step, v)}`);
				else varTexts.push(`${code(k)} is now ${show(step, v)}`);
				continue;
			}
			if (o !== undefined && isPointer(analysis, k, vars, step) && !isRef(o)) varTexts.push(`${code(k)} moved from ${show(prev, o)} to ${show(step, v)}`);
			else if (o !== undefined && isRef(o) && v.v === null) varTexts.push(`${code(k)} is now None`);
			else varTexts.push(`${code(k)} is now ${show(step, v)}`);
		}
	}

	// ------------------------------------------------ conditions, worked out from the next line
	let condText = '';
	if (sameFrame && step.ran != null && step.event === 'line') {
		const c = analysis.conds[String(step.ran)];
		if (c && step.next != null) {
			const inside = step.next >= c.body[0] && step.next <= c.body[1];
			if (inside) condText = `${code(c.text)} was true, so it goes inside`;
			else if (c.kind === 'while') condText = `${code(c.text)} was false, so the loop ends`;
			else condText = `${code(c.text)} was false, so it ${c.orelse && step.next >= c.orelse ? 'takes the other branch' : 'skips ahead'}`;
		}
	}

	// ------------------------------------------------ output
	let printText = '';
	if (step.stdout.length > prev.stdout.length) {
		const added = step.stdout.slice(prev.stdout.length).trim();
		printText = `printed ${added.length > 40 ? added.slice(0, 40) + '…' : added}`;
		ch.score += 1;
	}

	const pick = [...sentences, ...heapTexts, condText, ...varTexts, printText].filter(Boolean);
	if (ch.kind === 'none') {
		if (heapTexts.length || varTexts.length) ch.kind = 'change';
		else if (condText) ch.kind = 'cond';
		else if (printText) ch.kind = 'print';
	}
	if (!pick.length) ch.sentence = 'nothing changed here';
	else if (pick.length === 1) ch.sentence = pick[0];
	else ch.sentence = `${pick[0]}, and ${pick[1]}`;
	ch.sentence = ch.sentence.charAt(0).toUpperCase() + ch.sentence.slice(1);
	return ch;
}

function rootName(e: import('./types').RExpr): string | undefined {
	let x: import('./types').RExpr = e;
	while ('sub' in x) x = x.sub;
	if ('n' in x) return x.n;
	if ('attr' in x && 'n' in x.attr) return `${x.attr.n}.${x.f}`;
	return undefined;
}

/** For dp[i] -> i; for dp[i][j] -> "i,j" so grids can be addressed as one table. */
function cellPath(prev: Step, s: { c: import('./types').RExpr; i: import('./types').RExpr }, look: (n: string) => Val | undefined): number | string | undefined {
	const last = evalIndex(prev, s.i, look);
	if (last === undefined) return undefined;
	if ('sub' in s.c) {
		const row = evalIndex(prev, s.c.i, look);
		if (row === undefined) return undefined;
		return `${row},${last}`;
	}
	return last;
}
