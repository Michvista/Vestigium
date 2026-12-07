import type { VizContext, VizPlugin } from '../plugin';
import { fit, type Item } from '../scene';
import { looseVars } from '../../model/subjects';
import { num, scalar, show } from '../../model/state';

const clip = (s: string, n = 24) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function loose(ctx: VizContext) {
	return looseVars(ctx.step, ctx.run.subjectsAt(ctx.index));
}

/** Loose variables: name and value, the changed ones lit. */
export const varsPlugin: VizPlugin = {
	id: 'vars',
	label: 'Name and value',
	kinds: ['vars'],
	matches: (ctx) => (loose(ctx).length ? 0.5 : 0.01),
	draw(ctx) {
		const vs = loose(ctx);
		const items: Item[] = [];
		vs.forEach(([k, v], i) => {
			const changed = ctx.changes.vars.has(k);
			const col = i % 3;
			const r = Math.floor(i / 3);
			items.push({ kind: 'box', key: `v:${k}`, x: 8 + col * 170, y: 8 + r * 44, w: 160, h: 36, text: clip(show(ctx.step, v), 16), sub: k, tone: changed ? 'changed' : 'base', badge: changed ? 'changed' : undefined });
		});
		if (!vs.length) items.push({ kind: 'text', key: 'none', x: 8, y: 24, text: 'no loose variables', tone: 'muted' });
		return fit(items, 8, 200, 40);
	}
};

/** Bit manipulation: integers as rows of 0s and 1s. */
export const bitsPlugin: VizPlugin = {
	id: 'bits',
	label: 'Bits',
	kinds: ['vars'],
	matches(ctx) {
		const ints = loose(ctx).filter(([, v]) => Number.isInteger(num(v)) && typeof scalar(v) === 'number');
		return ints.length && ctx.trace.analysis.bitOps ? 0.8 : ints.length ? 0.1 : 0;
	},
	draw(ctx) {
		const ints = loose(ctx).filter(([, v]) => Number.isInteger(num(v)) && typeof scalar(v) === 'number');
		const width = Math.min(32, Math.max(8, ...ints.map(([, v]) => Math.abs(num(v)!).toString(2).length + 1)));
		const prev = ctx.previous ? Object.fromEntries(looseVars(ctx.previous, ctx.run.subjectsAt(Math.max(0, ctx.index - 1)))) : {};
		const items: Item[] = [];
		const B = 22;
		ints.forEach(([k, v], r) => {
			const n = num(v)!;
			const p = num(prev[k]);
			const bits = toBits(n, width);
			const old = p !== undefined ? toBits(p, width) : bits;
			items.push({ kind: 'text', key: `bl:${k}`, x: 90, y: 24 + r * 34 + 16, text: `${k} = ${n}`, anchor: 'end', size: 12, mono: true, tone: ctx.changes.vars.has(k) ? 'changed' : 'base' });
			bits.forEach((b, j) => {
				const changed = b !== old[j];
				items.push({ kind: 'box', key: `b:${k}:${j}`, x: 100 + j * B, y: 24 + r * 34, w: B - 3, h: 26, text: b, tone: changed ? 'changed' : b === '1' ? 'current' : 'muted' });
			});
		});
		for (let j = 0; j < width; j++) items.push({ kind: 'text', key: `bp:${j}`, x: 100 + j * B + 9, y: 14, text: String(width - 1 - j), anchor: 'middle', size: 9, mono: true, tone: 'muted' });
		if (!ints.length) items.push({ kind: 'text', key: 'none', x: 8, y: 24, text: 'no integers yet', tone: 'muted' });
		return fit(items);
	}
};

function toBits(n: number, width: number): string[] {
	const v = BigInt.asUintN(width, BigInt(Math.trunc(n)));
	return v.toString(2).padStart(width, '0').split('');
}

/** Maths: the variables as a table that gains a row each time round a loop. */
export const mathsPlugin: VizPlugin = {
	id: 'maths',
	label: 'Table per loop',
	kinds: ['vars'],
	matches(ctx) {
		const structures = ctx.run.subjectsAt(ctx.index).filter((s) => s.kind === 'object' || s.kind === 'nodes' || s.kind === 'text');
		return ctx.trace.analysis.loops.length && !structures.length ? 0.7 : ctx.trace.analysis.loops.length ? 0.2 : 0;
	},
	draw(ctx) {
		const loops = new Set(ctx.trace.analysis.loops);
		const rows: { i: number; vals: Record<string, string> }[] = [];
		const cols: string[] = [];
		for (let i = 0; i <= ctx.index; i++) {
			const s = ctx.trace.steps[i];
			if (s.next == null || !loops.has(s.next)) continue;
			const vals: Record<string, string> = {};
			for (const [k, v] of looseVars(s, ctx.run.subjectsAt(i))) {
				if (num(v) === undefined && typeof scalar(v) !== 'string') continue;
				vals[k] = show(s, v);
				if (!cols.includes(k)) cols.push(k);
			}
			rows.push({ i, vals });
		}
		const shown = rows.slice(-12);
		const CW = 84;
		const items: Item[] = [];
		cols.slice(0, 7).forEach((c, j) => items.push({ kind: 'text', key: `h:${c}`, x: 8 + j * CW + 4, y: 16, text: c, size: 12, mono: true, tone: 'muted' }));
		shown.forEach((r, k) => {
			const last = k === shown.length - 1;
			cols.slice(0, 7).forEach((c, j) => {
				items.push({ kind: 'box', key: `r:${r.i}:${c}`, x: 8 + j * CW, y: 26 + k * 30, w: CW - 4, h: 26, text: clip(r.vals[c] ?? '', 10), tone: last ? 'changed' : 'base', badge: last && j === 0 ? 'latest' : undefined });
			});
		});
		if (!shown.length) items.push({ kind: 'text', key: 'none', x: 8, y: 40, text: 'the table gains a row each time round the loop', tone: 'muted' });
		return fit(items);
	}
};
