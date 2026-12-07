import type { VizPlugin } from '../plugin';
import { fit, type Item } from '../scene';
import { CELL, CELL_H, pointerVars, pointersUnder, row, title, useArrows } from '../draw';
import { isList, subjectNames, subjectNode, subjectRef } from './common';
import { isRef, visibleVars } from '../../model/state';

/** Prefix sums: the source list lined up above the list built from it, with the cells being added lit. */
export const alignedPlugin: VizPlugin = {
	id: 'aligned',
	label: 'Two lists lined up',
	kinds: ['object'],
	matches(ctx) {
		const n = subjectNode(ctx);
		if (!isList(n)) return 0;
		const src = source(ctx);
		return src ? 0.9 : 0;
	},
	draw(ctx) {
		const src = source(ctx)!;
		const ref = subjectRef(ctx)!;
		const items: Item[] = [];
		const x0 = 8;
		items.push(title('ts', x0, 14, src.name));
		items.push(...row(ctx, 'src', src.ref, ctx.step.heap[src.ref]?.items ?? [], x0, 24));
		const y1 = 24 + CELL_H + 34;
		items.push(title('tt', x0, y1 - 10, subjectNames(ctx).join(' = ')));
		const vals = subjectNode(ctx)?.items ?? [];
		items.push(...row(ctx, 'dst', ref, vals, x0, y1));
		items.push(...useArrows(ctx, ref, (p) => (typeof p === 'number' ? { x: x0 + p * CELL + CELL / 2 - 2, y: y1 } : undefined), 'dst'));
		items.push(...pointersUnder('dst', pointerVars(ctx, [...subjectNames(ctx), src.name]), x0, y1 + CELL_H + 20, vals.length, ctx.changes.vars));
		const s = fit(items);
		s.legend = ['read', 'changed'];
		return s;
	}
};

function source(ctx: import('../plugin').VizContext) {
	const vars = visibleVars(ctx.step);
	for (const n of subjectNames(ctx)) {
		for (const from of ctx.trace.analysis.builtFrom[n] ?? []) {
			const v = vars[from];
			if (isRef(v) && isList(ctx.step.heap[v.ref]) && v.ref !== subjectRef(ctx))
				return { name: from, ref: v.ref };
		}
	}
	return undefined;
}
