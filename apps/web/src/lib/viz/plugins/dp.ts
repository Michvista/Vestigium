import type { VizPlugin } from '../plugin';
import { fit, type Item } from '../scene';
import { CELL, CELL_H, pointerVars, pointersUnder, row, title, useArrows } from '../draw';
import { isGrid, isList, subjectNames, subjectNode, subjectRef } from './common';
import { drawGrid } from './grid';

/** Dynamic programming: the table filling in, with arrows from the cells each answer used. */
export const dpPlugin: VizPlugin = {
	id: 'dp',
	label: 'DP table',
	kinds: ['object'],
	matches(ctx) {
		const n = subjectNode(ctx);
		if (!isList(n)) return 0;
		return subjectNames(ctx).some((x) => ctx.trace.analysis.dpLike.includes(x)) ? 0.85 : 0.05;
	},
	draw(ctx) {
		const n = subjectNode(ctx);
		if (isGrid(ctx, n)) return drawGrid(ctx, true);
		const ref = subjectRef(ctx)!;
		const vals = n?.items ?? [];
		const x0 = 8;
		const y0 = 80;
		const items: Item[] = [title('t', x0, 14, subjectNames(ctx).join(' = '))];
		items.push(...row(ctx, 'dp', ref, vals, x0, y0));
		items.push(...useArrows(ctx, ref, (p) => (typeof p === 'number' ? { x: x0 + p * CELL + CELL / 2 - 2, y: y0 } : undefined), 'dp'));
		items.push(...pointersUnder('dp', pointerVars(ctx, subjectNames(ctx)), x0, y0 + CELL_H + 20, vals.length, ctx.changes.vars));
		const s = fit(items);
		s.legend = ['read', 'changed'];
		return s;
	}
};
