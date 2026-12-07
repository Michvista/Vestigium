import type { VizPlugin } from '../plugin';
import { fit, type Item, type Tone } from '../scene';
import { title, toneFor } from '../draw';
import { subjectNames, subjectNode, subjectRef } from './common';
import { isRef, keyOf, show } from '../../model/state';

const KW = 110;
const VW = 170;
const RH = 30;

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/** Hash maps: keys and values, with hit or miss on each lookup. */
export const hashmapPlugin: VizPlugin = {
	id: 'hashmap',
	label: 'Table',
	kinds: ['object'],
	matches(ctx) {
		const n = subjectNode(ctx);
		return n?.entries ? 0.55 : 0;
	},
	draw(ctx) {
		const ref = subjectRef(ctx)!;
		const n = subjectNode(ctx)!;
		const entries = (n.entries ?? []).slice(0, 40);
		const x0 = 8;
		const y0 = 30;
		const items: Item[] = [title('t', x0, 14, `${subjectNames(ctx).join(' = ')}  (${n.type}, ${n.size ?? entries.length} keys)`)];
		items.push({ kind: 'text', key: 'hk', x: x0 + 6, y: y0 + 12, text: 'key', tone: 'muted', size: 10 });
		items.push({ kind: 'text', key: 'hv', x: x0 + KW + 10, y: y0 + 12, text: 'value', tone: 'muted', size: 10 });
		entries.forEach(([k, v], i) => {
			const key = keyOf(ctx.step, k);
			const t = toneFor(ctx, ref, key);
			const y = y0 + 20 + i * RH;
			items.push({ kind: 'box', key: `k:${key}`, x: x0, y, w: KW - 4, h: RH - 4, text: clip(show(ctx.step, k), 14), tone: t.tone ?? 'base', badge: t.badge });
			const obj = isRef(v) && ctx.step.heap[v.ref]?.fields ? `→ ${ctx.step.heap[v.ref].type}(${show(ctx.step, v)})` : show(ctx.step, v);
			items.push({ kind: 'box', key: `v:${key}`, x: x0 + KW, y, w: VW, h: RH - 4, text: clip(obj, 22), tone: t.tone === 'changed' ? 'changed' : 'base' });
		});
		// A lookup for a key that is not there: show the missing key as a ghost row.
		const misses = [...(ctx.changes.lookups.get(ref) ?? [])].filter(([, hit]) => !hit);
		misses.slice(0, 2).forEach(([key], j) => {
			const y = y0 + 20 + (entries.length + j) * RH;
			items.push({ kind: 'box', key: `k:${key}`, x: x0, y, w: KW - 4, h: RH - 4, text: clip(key.replace(/^"|"$/g, ''), 14), tone: 'miss', badge: 'miss' });
		});
		if ((n.size ?? 0) > entries.length) items.push({ kind: 'text', key: 'more', x: x0, y: y0 + 20 + (entries.length + misses.length) * RH + 14, text: `+${(n.size ?? 0) - entries.length} more`, tone: 'muted', size: 11 });
		if (!entries.length && !misses.length) items.push({ kind: 'text', key: 'empty', x: x0 + 6, y: y0 + 36, text: 'empty', tone: 'muted' });
		const s = fit(items);
		s.legend = ['hit', 'miss', 'changed'];
		return s;
	}
};

/** Sets: chips, with hit or miss on each `in`. */
export const setPlugin: VizPlugin = {
	id: 'set',
	label: 'Chips',
	kinds: ['object'],
	matches(ctx) {
		const n = subjectNode(ctx);
		return n?.type === 'set' || n?.type === 'frozenset' ? 0.6 : 0;
	},
	draw(ctx) {
		const ref = subjectRef(ctx)!;
		const n = subjectNode(ctx)!;
		const vals = (n.items ?? []).slice(0, 60);
		const items: Item[] = [title('t', 8, 14, `${subjectNames(ctx).join(' = ')}  (set of ${n.size ?? vals.length})`)];
		let x = 8;
		let y = 28;
		const place = (text: string, key: string, tone: { tone?: Tone; badge?: string }) => {
			const w = Math.max(40, text.length * 8 + 20);
			if (x + w > 520) {
				x = 8;
				y += 36;
			}
			items.push({ kind: 'box', key: `chip:${key}`, shape: 'pill', x, y, w, h: 28, text, tone: tone.tone ?? 'base', badge: tone.badge });
			x += w + 8;
		};
		const lk = ctx.changes.lookups.get(ref);
		for (const v of vals) {
			const key = keyOf(ctx.step, v);
			const t = ctx.changes.cells.get(ref)?.has(key) ? { tone: 'changed' as const, badge: 'added' } : lk?.has(key) ? { tone: 'hit' as const, badge: 'hit' } : {};
			place(clip(show(ctx.step, v), 16), key, t);
		}
		for (const [key, hit] of lk ?? []) if (!hit) place(clip(key.replace(/^"|"$/g, ''), 16), key, { tone: 'miss', badge: 'miss' });
		if (!vals.length && !lk?.size) items.push({ kind: 'text', key: 'empty', x: 12, y: 46, text: 'empty set', tone: 'muted' });
		const s = fit(items);
		s.legend = ['hit', 'miss', 'changed'];
		return s;
	}
};
