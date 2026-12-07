import type { VizContext, VizPlugin } from '../plugin';
import { fit, type Item, type Tone } from '../scene';
import { isList, leaf, subjectNames, subjectNode } from './common';
import { isRef, keyOf, num, scalar, show, visibleVars } from '../../model/state';
import type { HeapNode, Step, Val } from '../../model/types';

interface G {
	nodes: Map<string, string>; // id -> label
	edges: { a: string; b: string; w?: string }[];
}

const GRAPHY = /^(graph|adj|adjacency|g|neighbors|neighbours|edges?_?map|children|prereq|deps|tree)$/i;
const EDGY = /edge|connections|roads|flights|times|prerequisites/i;

function member(step: Step, v: Val): { id: string; label: string; w?: string } | undefined {
	if (!isRef(v)) return { id: keyOf(step, v), label: show(step, v) };
	const n = step.heap[v.ref];
	if (n && isList(n) && n.items && (n.items.length === 2) && !isRef(n.items[0]) && num(n.items[1]) !== undefined) {
		return { id: keyOf(step, n.items[0]), label: show(step, n.items[0]), w: show(step, n.items[1]) };
	}
	return undefined;
}

export function readGraph(step: Step, n: HeapNode | undefined, name: string): G | undefined {
	if (!n) return undefined;
	const g: G = { nodes: new Map(), edges: [] };
	const addNode = (id: string, label: string) => g.nodes.has(id) || g.nodes.set(id, label);
	if (n.entries) {
		if (!n.entries.length) return undefined;
		for (const [k, v] of n.entries) {
			if (isRef(k)) return undefined;
			const a = keyOf(step, k);
			addNode(a, show(step, k));
			const inner = isRef(v) ? step.heap[v.ref] : undefined;
			if (!inner) return undefined;
			if (inner.items) {
				for (const x of inner.items) {
					const m = member(step, x);
					if (!m) return undefined;
					addNode(m.id, m.label);
					g.edges.push({ a, b: m.id, w: m.w });
				}
			} else if (inner.entries) {
				for (const [x, w] of inner.entries) {
					if (isRef(x)) return undefined;
					addNode(keyOf(step, x), show(step, x));
					g.edges.push({ a, b: keyOf(step, x), w: show(step, w) });
				}
			} else return undefined;
		}
		const keys = new Set(n.entries.map(([k]) => keyOf(step, k)));
		const members = new Set(g.edges.map((e) => e.b));
		const inKeys = [...members].filter((m) => keys.has(m)).length;
		if (members.size && inKeys / members.size < 0.5 && !GRAPHY.test(leaf(name))) return undefined;
		return g;
	}
	if (n.items && isList(n)) {
		const rows = n.items.map((v) => (isRef(v) ? step.heap[v.ref] : undefined));
		if (!rows.length || rows.some((r) => !r?.items)) return undefined;
		// edge list: pairs or triples of scalars
		const pairs = rows.every((r) => (r!.items!.length === 2 || r!.items!.length === 3) && r!.items!.every((x) => !isRef(x)));
		if (pairs && EDGY.test(leaf(name))) {
			for (const r of rows) {
				const [a, b, w] = r!.items!;
				addNode(keyOf(step, a), show(step, a));
				addNode(keyOf(step, b), show(step, b));
				g.edges.push({ a: keyOf(step, a), b: keyOf(step, b), w: w ? show(step, w) : undefined });
			}
			return g;
		}
		// adjacency list: row i holds the neighbours of node i
		for (let i = 0; i < rows.length; i++) addNode(String(i), String(i));
		for (let i = 0; i < rows.length; i++) {
			for (const x of rows[i]!.items!) {
				const m = member(step, x);
				const k = m ? Number(m.id) : NaN;
				if (!m || !Number.isInteger(k) || k < 0 || k >= rows.length) return undefined;
				g.edges.push({ a: String(i), b: m.id, w: m.w });
			}
		}
		return g;
	}
	return undefined;
}

function nodeStates(ctx: VizContext, g: G) {
	const step = ctx.step;
	const vars = visibleVars(step);
	const own = new Set(ctx.subject.kind === 'object' ? [ctx.subject.ref] : []);
	const waiting = new Set<string>();
	const done = new Set<string>();
	const current = new Map<string, string[]>();
	const extra = new Map<string, string[]>();
	const a = ctx.trace.analysis;
	for (const [name, v] of Object.entries(vars)) {
		const base = leaf(name);
		if (!isRef(v)) {
			const id = keyOf(step, v);
			if (g.nodes.has(id) && typeof scalar(v) !== 'boolean') {
				const l = current.get(id) ?? [];
				l.push(name);
				current.set(id, l);
			}
			continue;
		}
		if (own.has(v.ref)) continue;
		const n = step.heap[v.ref];
		if (!n) continue;
		const m = new Set(a.methods[name] ?? []);
		const isWork = n.type === 'deque' || a.heaps.includes(name) || m.has('popleft') || (m.has('append') && m.has('pop'));
		if (n.items && isWork) {
			for (const it of n.items) {
				if (!isRef(it)) {
					waiting.add(keyOf(step, it));
					continue;
				}
				const t = step.heap[it.ref];
				const last = t?.items?.filter((x) => !isRef(x)).map((x) => keyOf(step, x)).find((k) => g.nodes.has(k));
				if (t?.items) for (const x of t.items) if (!isRef(x) && g.nodes.has(keyOf(step, x)) && num(x) === undefined) waiting.add(keyOf(step, x));
				if (last) waiting.add(last);
			}
			continue;
		}
		const label = /dist|cost|best|time|d$/i.test(base) ? 'd' : /indeg|in_deg/i.test(base) ? 'in' : /color|state/i.test(base) ? 'c' : undefined;
		if ((n.type === 'set' || n.type === 'frozenset') && n.items) {
			for (const it of n.items) done.add(keyOf(step, it));
		} else if (n.entries) {
			if (label) for (const [k, x] of n.entries) push(extra, keyOf(step, k), `${label}=${fmt(step, x)}`);
			else if (/visit|seen|done|color/i.test(base)) for (const [k] of n.entries) done.add(keyOf(step, k));
		} else if (n.items && isList(n) && /order|result|^res$|topo|visit|seen|done|path/i.test(base) && !n.items.every((x) => typeof scalar(x) === 'boolean')) {
			for (const it of n.items) if (!isRef(it)) done.add(keyOf(step, it));
		} else if (n.items && isList(n)) {
			const allBool = n.items.every((x) => typeof scalar(x) === 'boolean');
			if (allBool && /visit|seen|done/i.test(base)) n.items.forEach((x, i) => scalar(x) && done.add(String(i)));
			else if (label && n.items.length === g.nodes.size) n.items.forEach((x, i) => push(extra, String(i), `${label}=${fmt(step, x)}`));
		}
	}
	return { waiting, done, current, extra };
}

const push = (m: Map<string, string[]>, k: string, v: string) => {
	const l = m.get(k) ?? [];
	l.push(v);
	m.set(k, l);
};
const fmt = (step: Step, v: Val) => {
	const n = num(v);
	return n === Infinity ? '∞' : show(step, v);
};

/** Graphs, BFS, DFS, topological sort and shortest paths. */
export const graphPlugin: VizPlugin = {
	id: 'graph',
	label: 'Graph',
	kinds: ['object'],
	matches(ctx) {
		const n = subjectNode(ctx);
		const name = subjectNames(ctx)[0] ?? '';
		const g = readGraph(ctx.step, n, name);
		if (!g) return 0;
		if (n?.entries) return 0.8;
		if (EDGY.test(leaf(name))) return 0.75;
		if (GRAPHY.test(leaf(name))) return 0.85;
		const rows = (n?.items ?? []).map((v) => (isRef(v) ? ctx.step.heap[v.ref]?.items?.length : -1));
		const ragged = new Set(rows).size > 1;
		return ragged ? 0.2 : 0.15;
	},
	draw(ctx) {
		const n = subjectNode(ctx);
		const name = subjectNames(ctx)[0] ?? '';
		const g = readGraph(ctx.step, n, name) ?? { nodes: new Map(), edges: [] };
		// Fixed circle from the whole run, in first-seen order.
		const order = ctx.run.once(`graph:order:${ctx.subject.key}`, () => {
			const ids: string[] = [];
			const labels = new Map<string, string>();
			ctx.trace.steps.forEach((s, i) => {
				const subj = ctx.run.subjectsAt(i).find((x) => x.key === ctx.subject.key);
				if (!subj || subj.kind !== 'object') return;
				const gg = readGraph(s, s.heap[subj.ref], name);
				if (!gg) return;
				for (const [id, label] of gg.nodes) if (!labels.has(id)) {
					labels.set(id, label);
					ids.push(id);
				}
			});
			return ids;
		});
		const ids = order.length ? order : [...g.nodes.keys()];
		const count = ids.length;
		const R = 18;
		const radius = Math.max(70, Math.min(220, count * 16));
		const cx = radius + 40;
		const cy = radius + 34;
		const pos = new Map<string, { x: number; y: number }>();
		ids.forEach((id, i) => {
			const t = (i / Math.max(1, count)) * Math.PI * 2 - Math.PI / 2;
			pos.set(id, { x: cx + radius * Math.cos(t), y: cy + radius * Math.sin(t) });
		});
		const st = nodeStates(ctx, g);
		const items: Item[] = [{ kind: 'text', key: 't', x: 8, y: 14, text: name, tone: 'muted', size: 12, mono: true }];
		const pairs = new Set(g.edges.map((e) => `${e.a}->${e.b}`));
		const drawn = new Set<string>();
		for (const e of g.edges) {
			const a = pos.get(e.a);
			const b = pos.get(e.b);
			if (!a || !b || e.a === e.b) continue;
			const both = pairs.has(`${e.b}->${e.a}`);
			const k = both ? [e.a, e.b].sort().join('~') : `${e.a}->${e.b}`;
			if (drawn.has(k)) continue;
			drawn.add(k);
			const dx = b.x - a.x;
			const dy = b.y - a.y;
			const d = Math.hypot(dx, dy) || 1;
			const ux = dx / d;
			const uy = dy / d;
			const hot = st.current.has(e.a) && (st.current.has(e.b) || st.waiting.has(e.b));
			items.push({ kind: 'arrow', key: `e:${k}`, x1: a.x + ux * R, y1: a.y + uy * R, x2: b.x - ux * (R + 2), y2: b.y - uy * (R + 2), head: !both, tone: hot ? 'read' : 'muted', label: e.w });
		}
		for (const id of ids) {
			const p = pos.get(id)!;
			const present = g.nodes.has(id);
			const cur = st.current.get(id);
			const tone: Tone = !present ? 'ghost' : cur ? 'current' : st.done.has(id) ? 'done' : st.waiting.has(id) ? 'waiting' : 'base';
			const badge = cur ? undefined : st.done.has(id) ? 'done' : st.waiting.has(id) ? 'waiting' : undefined;
			items.push({ kind: 'box', key: `n:${id}`, shape: 'circle', x: p.x - R, y: p.y - R, w: R * 2, h: R * 2, text: g.nodes.get(id) ?? id.replace(/^"|"$/g, ''), tone, badge });
			(cur ?? []).forEach((l, k) => items.push({ kind: 'pointer', key: `lbl:${l}`, x: p.x, y: p.y - R, text: l, dir: 'down', level: k, tone: ctx.changes.vars.has(l) ? 'changed' : 'current' }));
			const ex = st.extra.get(id);
			if (ex) items.push({ kind: 'text', key: `x:${id}`, x: p.x, y: p.y + R + 14, text: ex.join(' '), anchor: 'middle', size: 11, mono: true, tone: 'base' });
		}
		const s = fit(items);
		s.legend = ['current', 'waiting', 'done'];
		s.note = 'unseen · waiting · done';
		return s;
	}
};
