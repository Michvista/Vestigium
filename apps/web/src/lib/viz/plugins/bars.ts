import type { VizPlugin } from '../plugin';
import { fit, type Item } from '../scene';
import { pointerVars, pointersUnder, title, toneFor } from '../draw';
import { isNumberList, subjectNames, subjectNode, subjectRef } from './common';
import { keyOf, num } from '../../model/state';

const W = 34;
const H = 120;

/** Sorting: bars by height, swaps lit, and the finished part marked. */
export const barsPlugin: VizPlugin = {
	id: 'bars',
	label: 'Bars (sorting)',
	kinds: ['object'],
	matches(ctx) {
		const n = subjectNode(ctx);
		if (!isNumberList(n) || !n!.items!.length) return 0;
		return subjectNames(ctx).some((x) => ctx.trace.analysis.sortLike.includes(x)) ? 0.8 : 0.1;
	},
	draw(ctx) {
		const ref = subjectRef(ctx)!;
		const vals = (subjectNode(ctx)?.items ?? []).map((v) => num(v) ?? 0);
		const finite = vals.filter(Number.isFinite);
		const max = Math.max(1, ...finite.map(Math.abs));
		// A position is finished when nothing writes to it again for the rest of the run.
		const lastWrite = ctx.run.once(`bars:last:${ref}`, () => {
			const last = new Map<number, number>();
			for (let i = 1; i < ctx.trace.steps.length; i++) {
				const a = ctx.trace.steps[i - 1].heap[ref]?.items;
				const b = ctx.trace.steps[i].heap[ref]?.items;
				if (!a || !b) continue;
				b.forEach((v, j) => {
					if (keyOf(ctx.trace.steps[i], v) !== keyOf(ctx.trace.steps[i - 1], a[j])) last.set(j, i);
				});
			}
			return last;
		});
		const anyWrites = lastWrite.size > 0;
		const x0 = 8;
		const base = 26 + H;
		const items: Item[] = [title('t', x0, 14, subjectNames(ctx).join(' = '))];
		vals.forEach((v, i) => {
			const h = Math.max(4, (Math.abs(Number.isFinite(v) ? v : max) / max) * H);
			const t = toneFor(ctx, ref, i);
			const done = anyWrites && (lastWrite.get(i) ?? 0) <= ctx.index;
			items.push({
				kind: 'box',
				key: `bar:${i}`,
				shape: 'bar',
				x: x0 + i * W,
				y: base - h,
				w: W - 6,
				h,
				text: String(v),
				tone: t.tone ?? (done ? 'done' : 'base'),
				badge: t.badge ?? (done && i === vals.length - 1 ? 'sorted' : undefined)
			});
			items.push({ kind: 'text', key: `idx:${i}`, x: x0 + i * W + (W - 6) / 2, y: base + 14, text: String(i), tone: 'muted', anchor: 'middle', size: 10, mono: true });
		});
		items.push(...pointersUnder('b', pointerVars(ctx, subjectNames(ctx)), x0, base + 20, vals.length, ctx.changes.vars, W));
		const s = fit(items);
		s.legend = ['changed', 'read', 'done'];
		return s;
	}
};
