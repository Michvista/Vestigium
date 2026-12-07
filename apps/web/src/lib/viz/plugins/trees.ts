import { hierarchy, tree as d3tree } from 'd3-hierarchy';
import type { VizContext, VizPlugin } from '../plugin';
import { fit, type Item } from '../scene';
import { labelsFor } from '../draw';
import { isRef, keyOf, nodeLabel, show } from '../../model/state';
import type { Step } from '../../model/types';

type Kids = (step: Step, ref: string) => [string, string | undefined][];

/** left/right, with both slots kept so a lone right child stays on the right. */
const binaryKids: Kids = (step, ref) => {
	const f = step.heap[ref]?.fields ?? {};
	const l = f.left;
	const r = f.right;
	return [
		['L', isRef(l) ? l.ref : undefined],
		['R', isRef(r) ? r.ref : undefined]
	];
};

/** children as a list or a dict (tries): the edge label is the index or the key. */
const naryKids: Kids = (step, ref) => {
	const c = step.heap[ref]?.fields?.children;
	if (!isRef(c)) return [];
	const n = step.heap[c.ref];
	if (n?.items) return n.items.map((v, i) => [String(i), isRef(v) ? v.ref : undefined] as [string, string | undefined]);
	if (n?.entries) return n.entries.map(([k, v]) => [show(step, k), isRef(v) ? v.ref : undefined] as [string, string | undefined]);
	return [];
};

/** Paths from each root at one step: path -> ref. */
function pathsAt(step: Step, refs: string[], kids: Kids): Map<string, string> {
	const set = new Set(refs);
	const hasParent = new Set<string>();
	for (const r of refs) for (const [, c] of kids(step, r)) if (c && set.has(c)) hasParent.add(c);
	const roots = refs.filter((r) => !hasParent.has(r)).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
	const out = new Map<string, string>();
	const seen = new Set<string>();
	roots.forEach((root, k) => {
		const todo: [string, string][] = [[root, `T${k}`]];
		while (todo.length) {
			const [r, p] = todo.pop()!;
			if (seen.has(r) || out.size > 600) continue;
			seen.add(r);
			out.set(p, r);
			for (const [lab, c] of kids(step, r)) if (c && set.has(c)) todo.push([c, `${p}/${lab}`]);
		}
	});
	return out;
}

interface PNode {
	id: string;
	label: string;
	children: PNode[];
	ghost?: boolean;
}

/** One layout for the whole run: the union of every path any node ever had. */
function layout(ctx: VizContext, cls: string, kids: Kids, binary: boolean) {
	return ctx.run.once(`tree:${cls}`, () => {
		const union = new Set<string>();
		const perStep: Map<string, string>[] = [];
		ctx.trace.steps.forEach((step, i) => {
			const s = ctx.run.subjectsAt(i).find((x) => x.kind === 'nodes' && x.cls === cls);
			const m = s && s.kind === 'nodes' ? pathsAt(step, s.refs, kids) : new Map<string, string>();
			perStep.push(m);
			for (const p of m.keys()) union.add(p);
		});
		const root: PNode = { id: '', label: '', children: [] };
		const byId = new Map<string, PNode>([['', root]]);
		const sorted = [...union].sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
		for (const p of sorted) {
			const parts = p.split('/');
			const parentId = parts.length === 1 ? '' : parts.slice(0, -1).join('/');
			const parent = byId.get(parentId);
			if (!parent) continue;
			const node: PNode = { id: p, label: parts[parts.length - 1], children: [] };
			byId.set(p, node);
			parent.children.push(node);
		}
		if (binary) {
			// keep left and right distinct: a lone child gets an invisible sibling
			for (const n of byId.values()) {
				if (!n.id || !n.children.length) continue;
				const has = new Set(n.children.map((c) => c.label));
				for (const side of ['L', 'R']) if (!has.has(side)) n.children.push({ id: `${n.id}/${side}`, label: side, children: [], ghost: true });
				n.children.sort((a, b) => a.label.localeCompare(b.label));
			}
		} else {
			for (const n of byId.values()) n.children.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
		}
		const h = hierarchy(root, (d) => d.children);
		d3tree<PNode>().nodeSize([binary ? 48 : 56, 70])(h);
		const pos = new Map<string, { x: number; y: number }>();
		let minX = Infinity;
		h.each((d) => {
			if (d.data.id) minX = Math.min(minX, d.x ?? 0);
		});
		h.each((d) => {
			if (d.data.id) pos.set(d.data.id, { x: (d.x ?? 0) - minX + 30, y: ((d.y ?? 0) - 70) + 40 });
		});
		// visited: nodes some variable held at any step so far
		const firstHeld = new Map<string, number>();
		ctx.trace.steps.forEach((step, i) => {
			for (const f of step.stack) for (const v of Object.values(f.vars)) if (isRef(v) && step.heap[v.ref]?.type === cls && !firstHeld.has(v.ref)) firstHeld.set(v.ref, i);
		});
		return { pos, perStep, firstHeld };
	});
}

function drawTree(ctx: VizContext, kids: Kids, binary: boolean) {
	if (ctx.subject.kind !== 'nodes') return fit([]);
	const cls = ctx.subject.cls;
	const { pos, perStep, firstHeld } = layout(ctx, cls, kids, binary);
	const paths = perStep[ctx.index];
	const where = new Map<string, string>();
	for (const [p, r] of paths) where.set(r, p);
	const step = ctx.step;
	const R = 19;
	const items: Item[] = [];
	const returned = step.event === 'return' && isRef(step.value) ? step.value.ref : undefined;
	for (const [p, r] of paths) {
		const at = pos.get(p);
		if (!at) continue;
		for (const [lab, c] of kids(step, r)) {
			if (!c) continue;
			const cp = where.get(c);
			const to = cp ? pos.get(cp) : undefined;
			if (!to) continue;
			const changed = ctx.changes.cells.get(r)?.has(binary ? (lab === 'L' ? 'left' : 'right') : 'children') || ctx.changes.cells.get(childrenRef(step, r) ?? '')?.size;
			items.push({ kind: 'arrow', key: `e:${r}:${c}`, x1: at.x, y1: at.y + R, x2: to.x, y2: to.y - R, tone: changed ? 'changed' : 'muted', label: binary ? undefined : lab });
		}
	}
	for (const [p, r] of paths) {
		const at = pos.get(p);
		if (!at) continue;
		const labels = labelsFor(step, r);
		const changed = ctx.changes.cells.get(r)?.size;
		const visited = (firstHeld.get(r) ?? Infinity) <= ctx.index;
		const end = step.heap[r]?.fields;
		const isEnd = !!end && ['is_end', 'isEnd', 'end', 'is_word', 'isWord', 'word'].some((f) => f in end && keyOf(step, end[f]) === 'true');
		items.push({
			kind: 'box',
			key: `n:${r}`,
			shape: 'circle',
			x: at.x - R,
			y: at.y - R,
			w: R * 2,
			h: R * 2,
			text: nodeLabel(step, r) === cls ? '•' : nodeLabel(step, r),
			tone: r === returned ? 'returned' : changed ? 'changed' : labels.length ? 'current' : visited ? 'done' : 'base',
			badge: r === returned ? 'returned' : changed ? 'changed' : undefined,
			ring: isEnd
		});
		labels.forEach((l, k) => items.push({ kind: 'pointer', key: `lbl:${l}`, x: at.x, y: at.y - R, text: l, dir: 'down', level: k, tone: ctx.changes.vars.has(l) ? 'changed' : 'current' }));
	}
	const s = fit(items, 16, 200, 90);
	s.legend = binary ? ['current', 'done', 'changed', 'returned'] : ['current', 'done', 'changed'];
	return s;
}

function childrenRef(step: Step, r: string) {
	const c = step.heap[r]?.fields?.children;
	return isRef(c) ? c.ref : undefined;
}

/** Trees and BSTs: the tree with the visited path lit; positions fixed for the whole run. */
export const binaryTreePlugin: VizPlugin = {
	id: 'bintree',
	label: 'Binary tree',
	kinds: ['nodes'],
	matches(ctx) {
		if (ctx.subject.kind !== 'nodes') return 0;
		const f = ctx.step.heap[ctx.subject.refs[0]]?.fields;
		return f && 'left' in f && 'right' in f ? 0.9 : 0;
	},
	draw: (ctx) => drawTree(ctx, binaryKids, true)
};

/** General trees, family trees and tries. */
export const naryTreePlugin: VizPlugin = {
	id: 'ntree',
	label: 'Tree / trie',
	kinds: ['nodes'],
	matches(ctx) {
		if (ctx.subject.kind !== 'nodes') return 0;
		const f = ctx.step.heap[ctx.subject.refs[0]]?.fields;
		return f && 'children' in f ? 0.9 : 0;
	},
	draw: (ctx) => drawTree(ctx, naryKids, false)
};
