// Shared drawing helpers for plugins: rows of cells, pointers under them, tones from changes.
import type { VizContext } from './plugin';
import type { Box, Item, Pointer, Tone } from './scene';
import { isRef, isSelf, num, scalar, show, visibleVars } from '../model/state';
import type { Step, Val } from '../model/types';

export const CELL = 46;
export const CELL_H = 40;

export function toneFor(ctx: VizContext, ref: string | undefined, pos: number | string): { tone?: Tone; badge?: string } {
	if (!ref) return {};
	const ch = ctx.changes;
	if (ch.cells.get(ref)?.has(pos)) return { tone: 'changed', badge: 'new' };
	const lk = ch.lookups.get(ref);
	const lkKey = typeof pos === 'number' ? JSON.stringify(pos) : pos;
	if (lk?.has(lkKey)) return lk.get(lkKey) ? { tone: 'hit', badge: 'hit' } : { tone: 'miss', badge: 'miss' };
	if (ch.reads.get(ref)?.has(pos)) return { tone: 'read', badge: 'read' };
	return {};
}

/** Integer variables that point into `name`: the parsed code says they are used as its index. */
export function pointerVars(ctx: VizContext, names: string[]): { name: string; value: number }[] {
	const a = ctx.trace.analysis;
	const vars = visibleVars(ctx.step);
	const wanted = new Set<string>();
	for (const n of names) {
		for (const v of a.indexVars[n] ?? []) wanted.add(v);
		for (const m of a.mids) {
			if ((a.indexVars[n] ?? []).includes(m.mid) || (a.indexVars[n] ?? []).includes(m.lo) || (a.indexVars[n] ?? []).includes(m.hi)) {
				wanted.add(m.mid);
				wanted.add(m.lo);
				wanted.add(m.hi);
			}
		}
	}
	const out: { name: string; value: number }[] = [];
	for (const w of wanted) {
		const v = vars[w];
		const n = num(v);
		if (n !== undefined && Number.isInteger(n) && typeof scalar(v) !== 'boolean') out.push({ name: w, value: n });
	}
	return out;
}

/** Labelled arrows under cells; an index equal to the length sits just past the end. */
export function pointersUnder(prefix: string, ptrs: { name: string; value: number }[], x0: number, y: number, len: number, changed: Set<string>, cell = CELL): Pointer[] {
	const byIdx = new Map<number, string[]>();
	for (const p of ptrs) {
		if (p.value < -1 || p.value > len) continue;
		const l = byIdx.get(p.value) ?? [];
		l.push(p.name);
		byIdx.set(p.value, l);
	}
	const out: Pointer[] = [];
	for (const [idx, names] of byIdx) {
		names.forEach((n, level) => {
			out.push({
				kind: 'pointer',
				key: `${prefix}:ptr:${n}`,
				x: x0 + idx * cell + cell / 2,
				y,
				text: n,
				dir: 'up',
				level,
				tone: changed.has(n) ? 'changed' : 'current'
			});
		});
	}
	return out;
}

/** Names of variables (anywhere visible) that hold this heap object. */
export function labelsFor(step: Step, ref: string): string[] {
	const vars = visibleVars(step);
	return Object.entries(vars)
		.filter(([k, v]) => isRef(v) && v.ref === ref && !isSelf(k))
		.map(([k]) => k);
}

export function cellText(step: Step, v: Val | undefined): string {
	const t = show(step, v);
	return t.length > 9 ? t.slice(0, 8) + '…' : t;
}

export function title(key: string, x: number, y: number, text: string): Item {
	return { kind: 'text', key, x, y, text, tone: 'muted', size: 12, mono: true };
}

export function row(
	ctx: VizContext,
	prefix: string,
	ref: string | undefined,
	values: (Val | undefined)[],
	x0: number,
	y0: number,
	opts: { indexes?: boolean; cell?: number; faded?: (i: number) => boolean; extra?: (i: number) => Partial<Box> } = {}
): Item[] {
	const cell = opts.cell ?? CELL;
	const items: Item[] = [];
	values.forEach((v, i) => {
		const t = toneFor(ctx, ref, i);
		const faded = opts.faded?.(i);
		items.push({
			kind: 'box',
			key: `${prefix}:cell:${i}`,
			x: x0 + i * cell,
			y: y0,
			w: cell - 4,
			h: CELL_H,
			text: cellText(ctx.step, v),
			tone: t.tone ?? (faded ? 'faded' : 'base'),
			badge: t.badge,
			...(opts.extra?.(i) ?? {})
		});
		if (opts.indexes !== false) {
			items.push({ kind: 'text', key: `${prefix}:idx:${i}`, x: x0 + i * cell + (cell - 4) / 2, y: y0 + CELL_H + 14, text: String(i), tone: 'muted', anchor: 'middle', size: 10, mono: true });
		}
	});
	return items;
}

/** DP: arrows from the cells each answer used to the cell it wrote. */
export function useArrows(ctx: VizContext, ref: string | undefined, at: (pos: number | string) => { x: number; y: number } | undefined, prefix: string): Item[] {
	if (!ref) return [];
	const out: Item[] = [];
	for (const u of ctx.changes.uses.get(ref) ?? []) {
		const to = at(u.to);
		if (!to) continue;
		u.from.forEach((f, k) => {
			const from = at(f);
			if (!from) return;
			const dist = Math.hypot(to.x - from.x, to.y - from.y);
			out.push({
				kind: 'arrow',
				key: `${prefix}:use:${k}`,
				x1: from.x,
				y1: from.y,
				x2: to.x,
				y2: to.y,
				bend: -Math.min(60, 14 + dist / 5),
				tone: 'read',
				head: true
			});
		});
	}
	return out;
}
