import type { VizContext, VizPlugin } from '../plugin';
import { fit, type Item } from '../scene';
import { cellText, title, toneFor, useArrows } from '../draw';
import { isGrid, rows, subjectNames, subjectNode, subjectRef } from './common';
import { isRef, num, visibleVars } from '../../model/state';
import type { Step } from '../../model/types';

function gridPointers(ctx: VizContext, step: Step): { r: number; c: number; names: string }[] {
	const vars = visibleVars(step);
	const out: { r: number; c: number; names: string }[] = [];
	for (const n of subjectNames(ctx)) {
		for (const [rv, cv] of ctx.trace.analysis.gridVars[n] ?? []) {
			const r = num(vars[rv]);
			const c = num(vars[cv]);
			if (r !== undefined && c !== undefined && Number.isInteger(r) && Number.isInteger(c)) out.push({ r, c, names: `${rv},${cv}` });
		}
	}
	return out;
}

/** Grids, flood fill, matrix problems and 2-D DP tables. */
export function drawGrid(ctx: VizContext, withUses: boolean) {
	const ref = subjectRef(ctx)!;
	const outer = subjectNode(ctx)!;
	const rs = rows(ctx, outer) ?? [];
	const width = rs[0]?.items?.length ?? 0;
	const cell = width > 14 || rs.length > 14 ? 28 : 40;
	const x0 = 30;
	const y0 = 40;
	const items: Item[] = [title('t', 8, 14, subjectNames(ctx).join(' = '))];

	const here = gridPointers(ctx, ctx.step);
	// Visited: every cell a pair of indexes pointed at so far in the run.
	const visited = ctx.run.once(`grid:visited:${ref}`, () => {
		const seen: Map<string, number> = new Map();
		ctx.trace.steps.forEach((s, i) => {
			for (const p of gridPointers(ctx, s)) {
				const k = `${p.r},${p.c}`;
				if (!seen.has(k)) seen.set(k, i);
			}
		});
		return seen;
	});
	const rowRefs = (outer.items ?? []).map((v) => (isRef(v) ? v.ref : ''));
	rs.forEach((r, i) => {
		items.push({ kind: 'text', key: `ri:${i}`, x: x0 - 8, y: y0 + i * cell + cell / 2 + 4, text: String(i), tone: 'muted', anchor: 'end', size: 10, mono: true });
		(r.items ?? []).forEach((v, j) => {
			const key = `${i},${j}`;
			const t = toneFor(ctx, rowRefs[i], j);
			const dp = ctx.changes.cells.get(ref)?.has(key) ? { tone: 'changed' as const, badge: 'new' } : {};
			const isHere = here.some((p) => p.r === i && p.c === j);
			const wasVisited = (visited.get(key) ?? Infinity) <= ctx.index;
			items.push({
				kind: 'box',
				key: `c:${key}`,
				x: x0 + j * cell,
				y: y0 + i * cell,
				w: cell - 3,
				h: cell - 3,
				text: cellText(ctx.step, v),
				tone: t.tone ?? dp.tone ?? (isHere ? 'current' : wasVisited ? 'done' : 'base'),
				badge: t.badge ?? dp.badge ?? (isHere ? 'here' : undefined),
				ring: isHere
			});
		});
	});
	for (let j = 0; j < width; j++) {
		items.push({ kind: 'text', key: `ci:${j}`, x: x0 + j * cell + cell / 2, y: y0 - 8, text: String(j), tone: 'muted', anchor: 'middle', size: 10, mono: true });
	}
	if (withUses) {
		items.push(
			...useArrows(ctx, ref, (p) => {
				const [r, c] = String(p).split(',').map(Number);
				if (!Number.isInteger(r) || !Number.isInteger(c)) return undefined;
				return { x: x0 + c * cell + cell / 2, y: y0 + r * cell + cell / 2 };
			}, 'g')
		);
	}
	const s = fit(items);
	s.legend = ['current', 'done', 'changed', 'read'];
	return s;
}

export const gridPlugin: VizPlugin = {
	id: 'grid',
	label: 'Grid',
	kinds: ['object'],
	matches(ctx) {
		const n = subjectNode(ctx);
		if (!isGrid(ctx, n)) return 0;
		const r = rows(ctx, n)!;
		const named = subjectNames(ctx).some((x) => ctx.trace.analysis.gridVars[x]);
		return r.length >= 2 || named ? (named ? 0.8 : 0.7) : 0.2;
	},
	draw: (ctx) => drawGrid(ctx, false)
};
