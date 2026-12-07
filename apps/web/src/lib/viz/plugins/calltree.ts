import { hierarchy, tree as d3tree } from 'd3-hierarchy';
import type { VizContext, VizPlugin } from '../plugin';
import { fit, type Item } from '../scene';
import { isRef, isSelf, show } from '../../model/state';
import type { Step } from '../../model/types';

export interface CallNode {
	id: number;
	fn: string;
	args: string;
	parent: number | null;
	children: number[];
	start: number;
	end: number | null;
	ret?: string;
	results: string[];
}

const argText = (step: Step, vars: Record<string, import('../../model/types').Val>, params?: string[]) =>
	Object.entries(vars)
		.filter(([k]) => !isSelf(k) && (!params || params.includes(k)))
		.slice(0, 3)
		.map(([, v]) => {
			const t = show(step, v);
			return t.length > 10 ? t.slice(0, 9) + '…' : t;
		})
		.join(', ');

/** Rebuild every call from the stacks the tracer recorded; returns end a call. */
export function buildCalls(steps: Step[], params: Record<string, string[]> = {}): CallNode[] {
	const nodes: CallNode[] = [];
	const path: number[] = [];
	// A list that ever shrinks is a working list (a path being built), not a list of results.
	const shrinks = new Set<string>();
	for (let i = 1; i < steps.length; i++) {
		for (const [r, b] of Object.entries(steps[i].heap)) {
			const a = steps[i - 1].heap[r];
			if (a?.items && b.items && (b.size ?? 0) < (a.size ?? 0)) shrinks.add(r);
		}
	}
	steps.forEach((s, i) => {
		const depth = s.stack.length;
		while (path.length > depth) path.pop();
		while (path.length < depth) {
			const f = s.stack[path.length];
			const parent = path.length ? path[path.length - 1] : null;
			const node: CallNode = { id: nodes.length, fn: f.fn, args: argText(s, f.vars, params[f.fn]), parent, children: [], start: i, end: null, results: [] };
			nodes.push(node);
			if (parent !== null) nodes[parent].children.push(node.id);
			path.push(node.id);
		}
		// results: a list held by an outer, different function grew while this call was on top
		if (i > 0 && depth && depth === steps[i - 1].stack.length) {
			const top = s.stack[depth - 1];
			const outer = new Set<string>();
			for (let k = 0; k < depth - 1; k++) if (s.stack[k].fn !== top.fn) for (const v of Object.values(s.stack[k].vars)) if (isRef(v)) outer.add(v.ref);
			const self = s.stack[depth - 1].vars.self ?? s.stack[depth - 1].vars.this;
			if (isRef(self)) for (const v of Object.values(s.heap[self.ref]?.fields ?? {})) if (isRef(v)) outer.add(v.ref);
			for (const r of outer) {
				const a = steps[i - 1].heap[r];
				const b = s.heap[r];
				if (!shrinks.has(r) && a?.items && b?.items && b.type === 'list' && (b.size ?? 0) === (a.size ?? 0) + 1) {
					nodes[path[path.length - 1]].results.push(show(s, b.items[b.items.length - 1]));
				}
			}
		}
		if (s.event === 'return' && path.length === depth && depth) {
			const n = nodes[path[path.length - 1]];
			n.end = i;
			n.ret = s.value ? show(s, s.value) : 'None';
		}
	});
	return nodes;
}

const NW = 92;
const NH = 34;

/** Recursion and backtracking: a tree of calls that grows, returns values and marks dead ends. */
export const callTreePlugin: VizPlugin = {
	id: 'calltree',
	label: 'Call tree',
	kinds: ['calls'],
	matches(ctx) {
		return ctx.trace.analysis.recursive.length ? 0.9 : 0;
	},
	draw(ctx) {
		const calls = ctx.run.once('calls', () => buildCalls(ctx.trace.steps, ctx.trace.analysis.params));
		const rec = new Set(ctx.trace.analysis.recursive);
		// Show the recursive calls only, rooted at the first one.
		const shown = calls.filter((c) => rec.has(c.fn)).slice(0, 400);
		const ids = new Set(shown.map((c) => c.id));
		const pos = ctx.run.once('calls:layout', () => {
			type T = { id: number; children: T[] };
			const build = (c: CallNode): T => ({ id: c.id, children: c.children.filter((k) => ids.has(k)).map((k) => build(calls[k])) });
			const roots = shown.filter((c) => c.parent === null || !ids.has(c.parent));
			const h = hierarchy<T>({ id: -1, children: roots.map(build) });
			d3tree<T>().nodeSize([NW + 10, 64])(h);
			let min = Infinity;
			h.each((d) => d.data.id >= 0 && (min = Math.min(min, d.x ?? 0)));
			const m = new Map<number, { x: number; y: number }>();
			h.each((d) => d.data.id >= 0 && m.set(d.data.id, { x: (d.x ?? 0) - min + 10, y: (d.y ?? 0) - 64 + 30 }));
			return m;
		});
		const active = activePath(calls, ctx);
		const items: Item[] = [];
		let results = 0;
		for (const c of shown) {
			if (c.start > ctx.index) continue;
			const p = pos.get(c.id);
			if (!p) continue;
			const finished = c.end !== null && c.end <= ctx.index;
			const justReturned = c.end === ctx.index;
			const kidsSoFar = c.children.filter((k) => ids.has(k) && calls[k].start <= ctx.index);
			const resultsSoFar = finished ? c.results : [];
			results += resultsSoFar.length;
			const dead = finished && !kidsSoFar.length && !c.results.length && (c.ret === 'None' || c.ret === 'False') && shown.some((x) => x.results.length);
			if (c.parent !== null && ids.has(c.parent)) {
				const q = pos.get(c.parent)!;
				items.push({ kind: 'arrow', key: `ce:${c.id}`, x1: q.x + NW / 2, y1: q.y + NH, x2: p.x + NW / 2, y2: p.y, tone: active.has(c.id) ? 'changed' : 'muted' });
			}
			items.push({
				kind: 'box',
				key: `c:${c.id}`,
				x: p.x,
				y: p.y,
				w: NW,
				h: NH,
				text: `${c.fn}(${c.args})`,
				sub: finished ? (resultsSoFar.length ? `✓ ${resultsSoFar[0]}` : dead ? '✗ dead end' : `↩ ${c.ret}`) : undefined,
				tone: justReturned ? 'returned' : active.has(c.id) ? 'current' : dead ? 'faded' : finished ? (resultsSoFar.length ? 'done' : 'base') : 'base',
				badge: justReturned ? 'returned' : active.has(c.id) && !finished ? 'running' : undefined
			});
		}
		const s = fit(items, 16, 200, 80);
		s.note = `${shown.filter((c) => c.start <= ctx.index).length} calls so far${results ? ` · ${results} results` : ''}`;
		s.legend = ['current', 'returned', 'done', 'faded'];
		return s;
	}
};

function activePath(calls: CallNode[], ctx: VizContext): Set<number> {
	const out = new Set<number>();
	for (const c of calls) if (c.start <= ctx.index && (c.end === null || c.end >= ctx.index)) out.add(c.id);
	return out;
}
