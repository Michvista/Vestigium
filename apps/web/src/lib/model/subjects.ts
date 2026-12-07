import type { Analysis, Step, Val } from './types';
import { isRef, isSelf, scalar, visibleVars } from './state';

/** Something the picture can draw: one data structure, the loose variables or the calls. */
export type Subject =
	| { kind: 'object'; key: string; ref: string; name: string; names: string[] }
	| { kind: 'nodes'; key: string; cls: string; refs: string[]; name: string; names: string[] }
	| { kind: 'text'; key: string; name: string; value: string }
	| { kind: 'vars'; key: 'vars'; name: string }
	| { kind: 'calls'; key: 'calls'; name: string };

const HIDDEN_CLASSES = new Set(['Solution']);

function smallTuple(step: Step, v: Val) {
	if (!isRef(v)) return false;
	const n = step.heap[v.ref];
	return !!n && n.type === 'tuple' && (n.items?.length ?? 0) <= 4 && n.items!.every((x) => !isRef(x));
}

/** Every heap object reachable from `ref` through list items, dict entries and fields. */
export function reachable(step: Step, ref: string, limit = 5000, onlyFields = false): Set<string> {
	const seen = new Set<string>();
	const todo = [ref];
	while (todo.length && seen.size < limit) {
		const r = todo.pop()!;
		if (seen.has(r)) continue;
		seen.add(r);
		const n = step.heap[r];
		if (!n) continue;
		const kids: Val[] = [];
		if (n.fields) kids.push(...Object.values(n.fields));
		if (!onlyFields) {
			if (n.items) kids.push(...n.items);
			if (n.entries) for (const [a, b] of n.entries) kids.push(a, b);
		}
		for (const k of kids) if (isRef(k) && !seen.has(k.ref)) todo.push(k.ref);
	}
	return seen;
}

/** Loose variables: everything the picture does not draw as a structure. */
export function looseVars(step: Step, subjects: Subject[]): [string, Val][] {
	const vars = visibleVars(step);
	const drawn = new Set<string>();
	for (const s of subjects) {
		if (s.kind === 'object' || s.kind === 'nodes') s.names.forEach((n) => drawn.add(n));
		if (s.kind === 'text') drawn.add(s.name);
	}
	return Object.entries(vars).filter(([k, v]) => {
		if (drawn.has(k) || isSelf(k)) return false;
		if (!isRef(v)) return true;
		return smallTuple(step, v) || !step.heap[v.ref];
	});
}

export function findSubjects(step: Step, analysis: Analysis): Subject[] {
	const vars = visibleVars(step);
	const containers = new Map<string, { name: string; names: string[] }>();
	const classes = new Map<string, { refs: Set<string>; names: string[] }>();
	const out: Subject[] = [];

	for (const [name, v] of Object.entries(vars)) {
		if (!isRef(v)) {
			const s = scalar(v);
			if (typeof s === 'string' && s.length > 0 && s.length <= 200 && analysis.indexVars[name]) {
				out.push({ kind: 'text', key: `text:${name}`, name, value: s });
			}
			continue;
		}
		const n = step.heap[v.ref];
		if (!n || smallTuple(step, v)) continue;
		if (n.fields) {
			if (HIDDEN_CLASSES.has(n.type) || isSelf(name)) continue;
			const c = classes.get(n.type) ?? { refs: new Set<string>(), names: [] };
			for (const r of reachable(step, v.ref, 5000)) {
				if (step.heap[r]?.type === n.type) c.refs.add(r);
			}
			c.names.push(name);
			classes.set(n.type, c);
			continue;
		}
		if (n.items || n.entries) {
			const c = containers.get(v.ref);
			if (c) c.names.push(name);
			else containers.set(v.ref, { name, names: [name] });
		}
	}

	// Nodes held by outer frames belong to the same structure (a recursive call only sees a
	// subtree, but the picture should keep the whole tree).
	const holders: Val[] = [];
	for (const f of step.stack) {
		for (const [k, v] of Object.entries(f.vars)) {
			if (isSelf(k)) continue;
			holders.push(v);
			const n = isRef(v) ? step.heap[v.ref] : undefined;
			if (n?.items && !n.fields) holders.push(...n.items.slice(0, 50));
		}
	}
	for (const [k, v] of Object.entries(vars)) if (k.startsWith('self.') || k.startsWith('this.')) holders.push(v);
	for (const v of holders) {
		{
			if (!isRef(v)) continue;
			const n = step.heap[v.ref];
			if (n?.fields && !HIDDEN_CLASSES.has(n.type) && !classes.has(n.type)) {
				classes.set(n.type, { refs: new Set(), names: [] });
			}
			const c = n?.fields ? classes.get(n.type) : undefined;
			if (!c) continue;
			for (const r of reachable(step, v.ref, 5000)) if (step.heap[r]?.type === n!.type) c.refs.add(r);
		}
	}

	// A container reachable from another drawn container (a row of a grid, a neighbour list)
	// is drawn inside its parent, not as a picture of its own.
	const roots = [...containers.keys()];
	const inside = new Set<string>();
	for (const r of roots) {
		for (const x of reachable(step, r, 2000)) if (x !== r && containers.has(x)) inside.add(x);
	}
	for (const [ref, c] of containers) {
		if (inside.has(ref)) {
			// keep it if the parent is also inside this one (mutual): first one wins
			continue;
		}
		out.push({ kind: 'object', key: `var:${c.name}`, ref, name: c.name, names: c.names });
	}
	for (const [cls, c] of classes) {
		if (c.refs.size) out.push({ kind: 'nodes', key: `nodes:${cls}`, cls, refs: [...c.refs], name: c.names[0] ?? cls, names: c.names });
	}
	return out;
}
