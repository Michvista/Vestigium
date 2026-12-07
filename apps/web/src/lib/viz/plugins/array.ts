import type { VizPlugin } from '../plugin';
import { fit, type Item } from '../scene';
import { CELL, CELL_H, pointerVars, pointersUnder, row, title } from '../draw';
import { isGrid, isList, isScalarList, subjectNames, subjectNode, subjectRef } from './common';
import type { Val } from '../../model/types';
import { num, visibleVars } from '../../model/state';

/** Row of boxes with indexes below, pointers as labelled arrows, a shaded window or a faded discard. */
export const arrayPlugin: VizPlugin = {
	id: 'array',
	label: 'Row of boxes',
	kinds: ['object', 'text'],
	matches(ctx) {
		if (ctx.subject.kind === 'text') return 0.7;
		const n = subjectNode(ctx);
		if (!isList(n) && n?.type !== 'deque') return 0;
		if (isGrid(ctx, n)) return 0.3;
		const indexed = subjectNames(ctx).some((x) => ctx.trace.analysis.indexVars[x]);
		return (isScalarList(n) ? 0.5 : 0.35) + (indexed ? 0.2 : 0);
	},
	draw(ctx) {
		const names = subjectNames(ctx);
		const ref = subjectRef(ctx);
		const values: Val[] =
			ctx.subject.kind === 'text' ? [...ctx.subject.value].map((c) => ({ v: c })) : (subjectNode(ctx)?.items ?? []);
		const ptrs = pointerVars(ctx, names);
		const a = ctx.trace.analysis;
		const x0 = 8;
		const y0 = 26;
		const items: Item[] = [title(`t`, x0, 14, names.join(' = '))];

		// Binary search: a mid worked out from two other indexes fades out the discarded part.
		const vars = visibleVars(ctx.step);
		const mid = a.mids.find((m) => ptrs.some((p) => p.name === m.mid || p.name === m.lo));
		let faded: ((i: number) => boolean) | undefined;
		if (mid) {
			const lo = num(vars[mid.lo]);
			const hi = num(vars[mid.hi]);
			if (lo !== undefined && hi !== undefined) {
				const hiIncl = hi >= values.length ? values.length - 1 : hi;
				faded = (i) => i < lo || i > hiIncl;
			}
		} else {
			// Two pointers or a sliding window: shade between two index variables.
			const inRange = ptrs.filter((p) => p.value >= 0 && p.value <= values.length);
			if (inRange.length >= 2) {
				const lo = Math.min(...inRange.map((p) => p.value));
				const hi = Math.max(...inRange.map((p) => p.value));
				const hiCell = Math.min(hi, values.length - 1);
				if (hiCell >= lo)
					items.push({ kind: 'band', key: 'window', x: x0 + lo * CELL - 3, y: y0 - 4, w: (hiCell - lo + 1) * CELL + 2, h: CELL_H + 8, tone: 'window', label: 'window' });
			}
		}
		items.push(...row(ctx, 'a', ref, values, x0, y0, { faded }));
		if (ptrs.some((p) => p.value === values.length)) {
			items.push({ kind: 'box', key: 'a:end', x: x0 + values.length * CELL, y: y0, w: CELL - 4, h: CELL_H, text: '', tone: 'ghost', sub: 'end' });
		}
		items.push(...pointersUnder('a', ptrs, x0, y0 + CELL_H + 20, values.length, ctx.changes.vars));
		if (!values.length) items.push({ kind: 'text', key: 'empty', x: x0, y: y0 + 24, text: 'empty', tone: 'muted' });
		const s = fit(items);
		if (faded) s.legend = ['faded'];
		return s;
	}
};
