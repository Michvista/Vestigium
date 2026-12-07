import type { VizPlugin } from '../plugin';
import { fit, type Item } from '../scene';
import { CELL, CELL_H, row, title, toneFor, cellText } from '../draw';
import { isList, isNumberList, subjectNames, subjectNode, subjectRef } from './common';
import { isRef, num, visibleVars } from '../../model/state';

/** Intervals and greedy: bars on a number line. Offered for any list of number pairs, never assumed. */
export const intervalsPlugin: VizPlugin = {
	id: 'intervals',
	label: 'Intervals on a number line',
	kinds: ['object'],
	offerOnly: true,
	matches(ctx) {
		const n = subjectNode(ctx);
		if (!isList(n) || !n!.items?.length) return 0;
		return pairs(ctx) ? 0.5 : 0;
	},
	draw(ctx) {
		const ps = pairs(ctx) ?? [];
		const ref = subjectRef(ctx);
		const lo = Math.min(...ps.map((p) => p[0]));
		const hi = Math.max(...ps.map((p) => p[1]));
		const span = Math.max(1, hi - lo);
		const W = 460;
		const sx = (v: number) => 30 + ((v - lo) / span) * W;
		const items: Item[] = [title('t', 8, 14, subjectNames(ctx).join(' = '))];
		ps.forEach(([a, b], i) => {
			const t = toneFor(ctx, ref, i);
			items.push({ kind: 'box', key: `iv:${i}`, shape: 'pill', x: sx(a), y: 30 + i * 30, w: Math.max(8, sx(b) - sx(a)), h: 22, text: `${a}–${b}`, tone: t.tone ?? 'base', badge: t.badge });
		});
		const axisY = 30 + ps.length * 30 + 10;
		items.push({ kind: 'arrow', key: 'axis', x1: 24, y1: axisY, x2: 30 + W + 10, y2: axisY, tone: 'muted' });
		const ticks = Math.min(10, span);
		for (let k = 0; k <= ticks; k++) {
			const v = lo + Math.round((span * k) / ticks);
			items.push({ kind: 'text', key: `tick:${k}`, x: sx(v), y: axisY + 16, text: String(v), anchor: 'middle', tone: 'muted', size: 10, mono: true });
		}
		return fit(items);
	}
};

function pairs(ctx: import('../plugin').VizContext): [number, number][] | undefined {
	const n = subjectNode(ctx);
	const out: [number, number][] = [];
	for (const v of n?.items ?? []) {
		if (!isRef(v)) return undefined;
		const p = ctx.step.heap[v.ref];
		if (!p?.items || p.items.length !== 2) return undefined;
		const a = num(p.items[0]);
		const b = num(p.items[1]);
		if (a === undefined || b === undefined || !Number.isFinite(a) || !Number.isFinite(b)) return undefined;
		out.push([a, b]);
	}
	return out.length ? out : undefined;
}

const lowbit = (i: number) => i & -i;

/** Fenwick tree: the list, with the range each cell covers drawn under it. Chosen from the menu. */
export const fenwickPlugin: VizPlugin = {
	id: 'fenwick',
	label: 'Fenwick tree ranges',
	kinds: ['object'],
	offerOnly: true,
	matches: (ctx) => (isNumberList(subjectNode(ctx)) && (subjectNode(ctx)?.items?.length ?? 0) > 1 ? 0.3 : 0),
	draw(ctx) {
		const ref = subjectRef(ctx);
		const vals = subjectNode(ctx)?.items ?? [];
		const items: Item[] = [title('t', 8, 14, subjectNames(ctx).join(' = ') + '  (1-indexed; cell i covers (i - lowbit(i), i])')];
		items.push(...row(ctx, 'fw', ref, vals, 8, 26));
		for (let i = 1; i < vals.length; i++) {
			const from = i - lowbit(i) + 1;
			const level = Math.log2(lowbit(i));
			const t = toneFor(ctx, ref, i);
			items.push({ kind: 'box', key: `fw:r:${i}`, shape: 'bar', x: 8 + from * CELL, y: 26 + CELL_H + 26 + level * 16, w: (i - from + 1) * CELL - 4, h: 10, text: '', tone: t.tone ?? 'muted' });
		}
		return fit(items);
	}
};

/** Segment tree stored in a list (node 1 is the root, children 2i and 2i+1). Chosen from the menu. */
export const segmentPlugin: VizPlugin = {
	id: 'segtree',
	label: 'Segment tree',
	kinds: ['object'],
	offerOnly: true,
	matches: (ctx) => (isNumberList(subjectNode(ctx)) && (subjectNode(ctx)?.items?.length ?? 0) > 3 ? 0.3 : 0),
	draw(ctx) {
		const ref = subjectRef(ctx);
		const vals = subjectNode(ctx)?.items ?? [];
		const m = vals.length;
		// how many leaves: another list whose length fits 2n..4n, else m/4 for the usual 4n layout
		let n = 0;
		for (const v of Object.values(visibleVars(ctx.step))) {
			const l = isRef(v) ? ctx.step.heap[v.ref]?.items?.length : undefined;
			if (l && v && isRef(v) && v.ref !== ref && m >= 2 * l && m <= 4 * l) n = Math.max(n, l);
		}
		if (!n) n = Math.max(1, Math.floor(m / 4) || Math.floor(m / 2));
		const items: Item[] = [title('t', 8, 14, `${subjectNames(ctx).join(' = ')}  (node i covers [l, r] of ${n} leaves)`)];
		const R = 22;
		const width = Math.max(4, 2 ** Math.ceil(Math.log2(n))) * 60;
		const place = (i: number) => {
			const d = Math.floor(Math.log2(i));
			const k = i - 2 ** d;
			const span = width / 2 ** d;
			return { x: 12 + span * k + span / 2, y: 50 + d * 70 };
		};
		const walk = (i: number, l: number, r: number) => {
			if (i >= m || i > 256) return;
			const p = place(i);
			if (i > 1) {
				const q = place(Math.floor(i / 2));
				items.push({ kind: 'arrow', key: `st:e:${i}`, x1: q.x, y1: q.y + R, x2: p.x, y2: p.y - R, tone: 'muted' });
			}
			const t = toneFor(ctx, ref, i);
			items.push({ kind: 'box', key: `st:n:${i}`, shape: 'pill', x: p.x - R - 6, y: p.y - R, w: 2 * R + 12, h: 2 * R, text: cellText(ctx.step, vals[i]), sub: `[${l},${r}]`, tone: t.tone ?? 'base', badge: t.badge });
			if (l === r) return;
			const mid = Math.floor((l + r) / 2);
			walk(2 * i, l, mid);
			walk(2 * i + 1, mid + 1, r);
		};
		walk(1, 0, n - 1);
		return fit(items);
	}
};
