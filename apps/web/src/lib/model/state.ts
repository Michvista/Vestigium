import type { Frame, HeapNode, RExpr, Scalar, Step, Val } from './types';

const FLOAT_RE = /^-?(\d+\.\d*(e[+-]?\d+)?|\d+e[+-]?\d+|inf)$|^nan$/;

export const isRef = (v: Val | null | undefined): v is { ref: string } =>
	!!v && typeof v === 'object' && 'ref' in v;

export function scalar(v: Val | null | undefined): Scalar | undefined {
	if (!v || isRef(v)) return undefined;
	return v.v;
}

/** Floats come from the tracer as repr strings; turn the obvious ones back into numbers. */
export function num(v: Val | null | undefined): number | undefined {
	const s = scalar(v);
	if (typeof s === 'number') return s;
	if (typeof s === 'boolean') return s ? 1 : 0;
	if (typeof s === 'string' && FLOAT_RE.test(s)) {
		if (s === 'inf') return Infinity;
		if (s === '-inf') return -Infinity;
		return Number(s);
	}
	return undefined;
}

export function node(step: Step | undefined, v: Val | null | undefined): HeapNode | undefined {
	if (!step || !isRef(v)) return undefined;
	return step.heap[v.ref];
}

/** The receiver: Python's `self`, or `this` in TypeScript. */
export const isSelf = (name: string) => name === 'self' || name === 'this';

export const topFrame = (step: Step): Frame | undefined => step.stack[step.stack.length - 1];

export const LIST_TYPES = new Set(['list', 'tuple', 'deque', 'set', 'frozenset']);
export const isListLike = (n?: HeapNode) => !!n && !!n.items;
export const isDict = (n?: HeapNode) => !!n && !!n.entries;
export const isObject = (n?: HeapNode) => !!n && !!n.fields;

/**
 * The variables a line can see: the top frame, plus `self.x` for every field of `self`,
 * plus outer frames for names the top frame does not have.
 */
export function visibleVars(step: Step): Record<string, Val> {
	const out: Record<string, Val> = {};
	for (let i = step.stack.length - 1; i >= 0; i--) {
		const f = step.stack[i];
		for (const [k, v] of Object.entries(f.vars)) {
			if (!(k in out)) out[k] = v;
		}
		if (i === step.stack.length - 1) addSelf(step, f, out);
	}
	return out;
}

function addSelf(step: Step, f: Frame, out: Record<string, Val>) {
	const key = 'self' in f.vars ? 'self' : 'this';
	const self = node(step, f.vars[key]);
	if (self?.fields) {
		for (const [k, v] of Object.entries(self.fields)) out[`${key}.${k}`] = v;
	}
}

/** A stable text key for a value, so dict keys and set members can be compared across steps. */
export function keyOf(step: Step, v: Val | null | undefined, depth = 0): string {
	if (!v) return 'None';
	if (!isRef(v)) return JSON.stringify(v.v);
	const n = step.heap[v.ref];
	if (n && n.type === 'tuple' && n.items && depth < 4) {
		return '(' + n.items.map((x) => keyOf(step, x, depth + 1)).join(',') + ')';
	}
	return `ref:${v.ref}`;
}

/** Short label text for a value, as it should appear inside a box. */
export function show(step: Step, v: Val | null | undefined, depth = 0): string {
	if (v === null || v === undefined) return '';
	if (!isRef(v)) {
		const s = v.v;
		if (s === null) return 'None';
		if (typeof s === 'boolean') return s ? 'True' : 'False';
		return String(s);
	}
	const n = step.heap[v.ref];
	if (!n) return '…';
	if (n.fields) {
		const label = nodeLabel(step, v.ref);
		return label;
	}
	if (depth > 1) return n.type === 'tuple' ? '(…)' : n.items ? '[…]' : '{…}';
	if (n.items) {
		const inner = n.items.slice(0, 6).map((x) => show(step, x, depth + 1));
		if ((n.size ?? 0) > 6) inner.push('…');
		if (n.type === 'tuple') return `(${inner.join(', ')}${n.items.length === 1 ? ',' : ''})`;
		if (n.type === 'set' || n.type === 'frozenset') return `{${inner.join(', ')}}`;
		return `[${inner.join(', ')}]`;
	}
	if (n.entries) {
		const inner = n.entries.slice(0, 4).map(([a, b]) => `${show(step, a, depth + 1)}: ${show(step, b, depth + 1)}`);
		if ((n.size ?? 0) > 4) inner.push('…');
		return `{${inner.join(', ')}}`;
	}
	return n.repr ? n.type : n.type;
}

const VALUE_FIELDS = ['val', 'value', 'key', 'data', 'name', 'id', 'label', 'char', 'ch'];

/** The value a node shows on its face: its val/key/data field, or its type name. */
export function nodeLabel(step: Step, ref: string): string {
	const n = step.heap[ref];
	if (!n?.fields) return n?.type ?? '?';
	for (const f of VALUE_FIELDS) {
		if (f in n.fields) {
			const v = n.fields[f];
			if (!isRef(v)) return show(step, v);
		}
	}
	return n.type;
}

export function nodeValue(step: Step, ref: string): string | undefined {
	const n = step.heap[ref];
	if (!n?.fields) return undefined;
	for (const f of VALUE_FIELDS) if (f in n.fields && !isRef(n.fields[f])) return show(step, n.fields[f]);
	return undefined;
}

// ------------------------------------------------------------------ restricted evaluation

type Lookup = (name: string) => Val | undefined;

/**
 * Work out an index expression from the state before a line ran.
 * Only names, numbers, + - * //, indexing and field reads: never calls the user's code.
 */
export function evalR(step: Step, e: RExpr, lookup: Lookup): Val | undefined {
	if ('n' in e) return lookup(e.n);
	if ('c' in e) return { v: e.c };
	if ('op' in e) {
		if (e.op === 'neg') {
			const a = num(evalR(step, e.a, lookup));
			return a === undefined ? undefined : { v: -a };
		}
		const a = num(evalR(step, e.a, lookup));
		const b = num(evalR(step, (e as { b: RExpr }).b, lookup));
		if (a === undefined || b === undefined) return undefined;
		switch (e.op) {
			case '+':
				return { v: a + b };
			case '-':
				return { v: a - b };
			case '*':
				return { v: a * b };
			case '//':
				return b === 0 ? undefined : { v: Math.floor(a / b) };
		}
	}
	if ('sub' in e) {
		const c = evalR(step, e.sub, lookup);
		const i = evalR(step, e.i, lookup);
		if (!c || !i) return undefined;
		return indexInto(step, c, i);
	}
	if ('attr' in e) {
		const o = node(step, evalR(step, e.attr, lookup));
		return o?.fields?.[e.f];
	}
	return undefined;
}

export function indexInto(step: Step, container: Val, index: Val): Val | undefined {
	if (!isRef(container)) {
		const s = scalar(container);
		const i = num(index);
		if (typeof s === 'string' && i !== undefined) {
			const j = i < 0 ? s.length + i : i;
			return j >= 0 && j < s.length ? { v: s[j] } : undefined;
		}
		return undefined;
	}
	const n = step.heap[container.ref];
	if (!n) return undefined;
	if (n.items) {
		const i = num(index);
		if (i === undefined) return undefined;
		const j = i < 0 ? n.items.length + i : i;
		return n.items[j];
	}
	if (n.entries) {
		const k = keyOf(step, index);
		const hit = n.entries.find(([a]) => keyOf(step, a) === k);
		return hit?.[1];
	}
	return undefined;
}

/** Resolve an index expression to a concrete position: a number for lists, a key for dicts. */
export function evalIndex(step: Step, e: RExpr, lookup: Lookup): number | string | undefined {
	const v = evalR(step, e, lookup);
	if (!v) return undefined;
	const n = num(v);
	if (n !== undefined && Number.isInteger(n)) return n;
	return keyOf(step, v);
}

export function lookupIn(step: Step): Lookup {
	const vars = visibleVars(step);
	return (name) => vars[name];
}

/** Find the variable names that currently point to a given heap object. */
export function namesFor(step: Step, ref: string): string[] {
	const vars = visibleVars(step);
	return Object.entries(vars)
		.filter(([, v]) => isRef(v) && v.ref === ref)
		.map(([k]) => k);
}
