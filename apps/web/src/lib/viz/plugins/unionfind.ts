import { hierarchy, tree as d3tree } from 'd3-hierarchy';
import type { VizPlugin } from '../plugin';
import { fit, type Item } from '../scene';
import { leaf, isList, subjectNames, subjectNode, subjectRef } from './common';
import { isRef, keyOf, num, show } from '../../model/state';
import { toneFor } from '../draw';

const NAME = /^(parent|parents|par|p|root|roots|uf|leader|boss|fa)$/i;

/** Union-find: a parent list or dict that points into itself, drawn as small trees that merge. */
export const unionFindPlugin: VizPlugin = {
	id: 'unionfind',
	label: 'Union-find groups',
	kinds: ['object'],
	matches(ctx) {
		const n = subjectNode(ctx);
		const name = leaf(subjectNames(ctx)[0] ?? '');
		const p = parents(ctx.step, n);
		if (!p) return 0;
		return NAME.test(name) ? 0.85 : 0.1;
	},
	draw(ctx) {
		const n = subjectNode(ctx);
		const ref = subjectRef(ctx);
		const p = parents(ctx.step, n) ?? new Map<string, string>();
		const roots = [...p.keys()].filter((k) => p.get(k) === k || !p.has(p.get(k)!));
		const kids = new Map<string, string[]>();
		for (const [k, v] of p) if (k !== v && p.has(v)) kids.set(v, [...(kids.get(v) ?? []), k]);
		type T = { id: string; children: T[] };
		const build = (id: string, depth = 0): T => ({ id, children: depth > 30 ? [] : (kids.get(id) ?? []).map((c) => build(c, depth + 1)) });
		const items: Item[] = [{ kind: 'text', key: 't', x: 8, y: 14, text: `${subjectNames(ctx).join(' = ')}  (${roots.length} groups)`, tone: 'muted', size: 12, mono: true }];
		const R = 17;
		let x = 30;
		const labels = new Map<string, string>();
		if (n?.items) n.items.forEach((_, i) => labels.set(String(i), String(i)));
		if (n?.entries) n.entries.forEach(([k]) => labels.set(keyOf(ctx.step, k), show(ctx.step, k)));
		for (const r of roots) {
			const h = hierarchy(build(r));
			d3tree<T>().nodeSize([44, 58])(h);
			let min = Infinity;
			let max = -Infinity;
			h.each((d) => {
				min = Math.min(min, d.x ?? 0);
				max = Math.max(max, d.x ?? 0);
			});
			h.each((d) => {
				const px = x + (d.x ?? 0) - min;
				const py = 44 + (d.y ?? 0);
				if (d.parent) {
					const qx = x + (d.parent.x ?? 0) - min;
					const qy = 44 + (d.parent.y ?? 0);
					items.push({ kind: 'arrow', key: `e:${d.data.id}`, x1: px, y1: py - R, x2: qx, y2: qy + R, head: true, tone: toneFor(ctx, ref, posOf(d.data.id)).tone === 'changed' ? 'changed' : 'muted' });
				}
				const t = toneFor(ctx, ref, posOf(d.data.id));
				items.push({ kind: 'box', key: `n:${d.data.id}`, shape: 'circle', x: px - R, y: py - R, w: R * 2, h: R * 2, text: labels.get(d.data.id) ?? d.data.id, tone: t.tone ?? (d.parent ? 'base' : 'current'), badge: t.badge ?? (d.parent ? undefined : 'root') });
			});
			x += max - min + 64;
		}
		const s = fit(items);
		s.note = 'arrows point to the parent; a root points to itself';
		return s;
	}
};

const posOf = (id: string) => (/^-?\d+$/.test(id) ? Number(id) : id);

function parents(step: import('../../model/types').Step, n?: import('../../model/types').HeapNode): Map<string, string> | undefined {
	if (!n) return undefined;
	const out = new Map<string, string>();
	if (isList(n) && n.items?.length) {
		for (let i = 0; i < n.items.length; i++) {
			const v = num(n.items[i]);
			if (v === undefined || !Number.isInteger(v) || v < 0 || v >= n.items.length) return undefined;
			out.set(String(i), String(v));
		}
		return [...out].some(([k, v]) => k === v) ? out : undefined;
	}
	if (n.entries?.length) {
		for (const [k, v] of n.entries) {
			if (isRef(k) || isRef(v)) return undefined;
			out.set(keyOf(step, k), keyOf(step, v));
		}
		const keys = new Set(out.keys());
		return [...out.values()].every((v) => keys.has(v)) ? out : undefined;
	}
	return undefined;
}
