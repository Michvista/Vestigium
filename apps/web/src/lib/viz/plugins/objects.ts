import type { VizPlugin } from '../plugin';
import { fit, type Item } from '../scene';
import { isRef, show } from '../../model/state';
import { labelsFor } from '../draw';
import type { Val } from '../../model/types';

const BW = 150;
const LH = 16;

/** Never blank: every object as a box with its fields, and arrows between them. */
export const objectsPlugin: VizPlugin = {
	id: 'objects',
	label: 'Boxes and arrows',
	kinds: ['object', 'nodes'],
	matches: () => 0.05,
	draw(ctx) {
		const step = ctx.step;
		const s = ctx.subject;
		const roots = s.kind === 'object' ? [s.ref] : s.kind === 'nodes' ? s.refs : [];
		// lay out by distance from the roots
		const depth = new Map<string, number>();
		const queue: string[] = [];
		const rootSet = new Set(roots);
		const incoming = new Set<string>();
		for (const r of roots) for (const v of kids(step, r)) if (isRef(v)) incoming.add(v.ref);
		for (const r of roots.filter((r) => !incoming.has(r) || s.kind === 'object')) {
			depth.set(r, 0);
			queue.push(r);
		}
		if (!queue.length && roots.length) {
			depth.set(roots[0], 0);
			queue.push(roots[0]);
		}
		while (queue.length && depth.size < 40) {
			const r = queue.shift()!;
			for (const v of kids(step, r)) {
				if (isRef(v) && step.heap[v.ref] && !depth.has(v.ref)) {
					depth.set(v.ref, depth.get(r)! + 1);
					queue.push(v.ref);
				}
			}
		}
		for (const r of rootSet) if (!depth.has(r) && depth.size < 40) depth.set(r, 0);
		const cols = new Map<number, string[]>();
		for (const [r, d] of depth) cols.set(d, [...(cols.get(d) ?? []), r]);
		const pos = new Map<string, { x: number; y: number; h: number }>();
		const items: Item[] = [];
		for (const [d, refs] of [...cols].sort((a, b) => a[0] - b[0])) {
			let y = 30;
			for (const r of refs) {
				const n = step.heap[r];
				const lines = describe(step, r);
				const h = 24 + lines.length * LH;
				pos.set(r, { x: 20 + d * (BW + 60), y, h });
				const changed = ctx.changes.cells.get(r)?.size;
				items.push({ kind: 'box', key: `o:${r}`, x: 20 + d * (BW + 60), y, w: BW, h, text: '', header: n?.type ?? '?', lines: lines.map((l) => l.text), tone: changed ? 'changed' : 'base', badge: changed ? 'changed' : undefined });
				labelsFor(step, r).forEach((l, k) => items.push({ kind: 'pointer', key: `lbl:${l}`, x: 20 + d * (BW + 60) + 30 + k * 4, y, text: l, dir: 'down', level: k, tone: 'current' }));
				y += h + 24;
			}
		}
		for (const [r, p] of pos) {
			describe(step, r).forEach((l, i) => {
				if (!l.ref) return;
				const q = pos.get(l.ref);
				if (!q) return;
				const y1 = p.y + 24 + i * LH + 4;
				const back = q.x <= p.x;
				items.push({ kind: 'arrow', key: `a:${r}:${i}`, x1: p.x + BW - 6, y1, x2: back ? q.x + BW : q.x, y2: q.y + 12, head: true, tone: 'muted', bend: back ? 30 : 0 });
			});
		}
		return fit(items);
	}
};

function kids(step: import('../../model/types').Step, r: string): Val[] {
	const n = step.heap[r];
	if (!n) return [];
	if (n.fields) return Object.values(n.fields);
	if (n.items) return n.items;
	if (n.entries) return n.entries.flat();
	return [];
}

function describe(step: import('../../model/types').Step, r: string): { text: string; ref?: string }[] {
	const n = step.heap[r];
	if (!n) return [];
	const clip = (s: string) => (s.length > 18 ? s.slice(0, 17) + '…' : s);
	const one = (k: string, v: Val) => (isRef(v) && (step.heap[v.ref]?.fields || step.heap[v.ref]?.items || step.heap[v.ref]?.entries) ? { text: `${k}: →`, ref: v.ref } : { text: clip(`${k}: ${show(step, v)}`) });
	if (n.fields) return Object.entries(n.fields).slice(0, 12).map(([k, v]) => one(k, v));
	if (n.items) return n.items.slice(0, 12).map((v, i) => one(String(i), v));
	if (n.entries) return n.entries.slice(0, 12).map(([k, v]) => one(show(step, k), v));
	return [{ text: n.repr ? n.type : '' }];
}
