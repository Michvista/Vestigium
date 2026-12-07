import type { VizPlugin } from '../plugin';
import { fit, type Item } from '../scene';
import { row, title, toneFor, cellText } from '../draw';
import { isList, subjectNames, subjectNode, subjectRef } from './common';

/** Heaps: the same data as a tree and as a list, side by side. */
export const heapPlugin: VizPlugin = {
	id: 'heap',
	label: 'Heap (tree + list)',
	kinds: ['object'],
	matches(ctx) {
		const n = subjectNode(ctx);
		if (!isList(n)) return 0;
		return subjectNames(ctx).some((x) => ctx.trace.analysis.heaps.includes(x)) ? 0.9 : 0.05;
	},
	draw(ctx) {
		const ref = subjectRef(ctx)!;
		const vals = (subjectNode(ctx)?.items ?? []).slice(0, 31);
		const items: Item[] = [title('t', 8, 14, subjectNames(ctx).join(' = ') + '  (as a tree)')];
		const depth = Math.max(1, Math.ceil(Math.log2(vals.length + 1)));
		const width = Math.max(4, 2 ** (depth - 1)) * 52;
		const R = 20;
		const pos = (i: number) => {
			const d = Math.floor(Math.log2(i + 1));
			const k = i - (2 ** d - 1);
			const span = width / 2 ** d;
			return { x: 12 + span * k + span / 2, y: 46 + d * 62 };
		};
		vals.forEach((v, i) => {
			if (i > 0) {
				const a = pos(Math.floor((i - 1) / 2));
				const b = pos(i);
				items.push({ kind: 'arrow', key: `h:e:${i}`, x1: a.x, y1: a.y + R, x2: b.x, y2: b.y - R, tone: 'muted' });
			}
		});
		vals.forEach((v, i) => {
			const p = pos(i);
			const t = toneFor(ctx, ref, i);
			items.push({ kind: 'box', key: `h:n:${i}`, shape: 'circle', x: p.x - R, y: p.y - R, w: R * 2, h: R * 2, text: cellText(ctx.step, v), tone: t.tone ?? (i === 0 ? 'current' : 'base'), badge: t.badge ?? (i === 0 ? 'top' : undefined) });
		});
		const ly = 46 + depth * 62 + 10;
		items.push(title('tl', 8, ly, 'as a list'));
		items.push(...row(ctx, 'hl', ref, vals, 8, ly + 10));
		if ((subjectNode(ctx)?.items?.length ?? 0) === 0) items.push({ kind: 'text', key: 'h:empty', x: 12, y: 50, text: 'empty', tone: 'muted' });
		return fit(items);
	}
};
