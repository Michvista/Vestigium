import type { VizContext, VizPlugin } from '../plugin';
import { fit, type Item } from '../scene';
import { cellText, title, toneFor } from '../draw';
import { isList, methodsOf, subjectNames, subjectNode, subjectRef } from './common';
import { keyOf } from '../../model/state';
import type { Val } from '../../model/types';

/** What left the structure on this step: drawn as a ghost on the side it left from. */
function leaving(ctx: VizContext): { val: Val; end: 'front' | 'back' } | undefined {
	const ref = subjectRef(ctx);
	if (!ref || !ctx.previous) return undefined;
	const a = ctx.previous.heap[ref]?.items;
	const b = ctx.step.heap[ref]?.items;
	if (!a || !b || a.length !== b.length + 1) return undefined;
	const ka = a.map((v) => keyOf(ctx.previous!, v));
	const kb = b.map((v) => keyOf(ctx.step, v));
	if (ka.slice(0, -1).join('|') === kb.join('|')) return { val: a[a.length - 1], end: 'back' };
	if (ka.slice(1).join('|') === kb.join('|')) return { val: a[0], end: 'front' };
	return undefined;
}

const SW = 96;
const SH = 34;

/** Stacks and monotonic stacks: a vertical pile, items entering and leaving at the top. */
export const stackPlugin: VizPlugin = {
	id: 'stack',
	label: 'Stack',
	kinds: ['object'],
	matches(ctx) {
		const n = subjectNode(ctx);
		if (!isList(n) && n?.type !== 'deque') return 0;
		if (n?.type === 'tuple') return 0;
		const m = methodsOf(ctx);
		const onlyStack = m.has('append') && m.has('pop') && !m.has('popleft') && !m.has('appendleft') && !m.has('insert');
		const indexWrites = subjectNames(ctx).some((x) => ctx.trace.analysis.dpLike.includes(x) || ctx.trace.analysis.sortLike.includes(x));
		if (onlyStack && !indexWrites) return n?.type === 'deque' ? 0.85 : 0.75;
		return 0.1;
	},
	draw(ctx) {
		const ref = subjectRef(ctx)!;
		const vals = subjectNode(ctx)?.items ?? [];
		const shown = vals.slice(-12);
		const skip = vals.length - shown.length;
		const x0 = 30;
		const top = 40;
		const h = Math.max(shown.length, 1) * SH;
		const items: Item[] = [title('t', 8, 14, subjectNames(ctx).join(' = '))];
		const gone = leaving(ctx);
		if (gone && gone.end === 'back') {
			items.push({ kind: 'box', key: `s:cell:${vals.length}`, x: x0, y: top - SH + 10, w: SW, h: SH - 4, text: cellText(ctx.step, gone.val), tone: 'ghost', badge: 'popped' });
		}
		shown.forEach((v, k) => {
			const i = k + skip;
			const t = toneFor(ctx, ref, i);
			items.push({ kind: 'box', key: `s:cell:${i}`, x: x0, y: top + 10 + (shown.length - 1 - k) * SH, w: SW, h: SH - 4, text: cellText(ctx.step, v), tone: t.tone ?? 'base', badge: t.badge === 'new' ? 'pushed' : t.badge });
			items.push({ kind: 'text', key: `s:i:${i}`, x: x0 - 8, y: top + 10 + (shown.length - 1 - k) * SH + 20, text: String(i), tone: 'muted', anchor: 'end', size: 10, mono: true });
		});
		if (skip) items.push({ kind: 'text', key: 's:more', x: x0 + SW / 2, y: top + 10 + h + 16, text: `+${skip} below`, tone: 'muted', anchor: 'middle', size: 11 });
		items.push({ kind: 'text', key: 's:top', x: x0 + SW + 12, y: top + 30, text: vals.length ? '← top' : 'empty', tone: 'muted', size: 11 });
		items.push({ kind: 'band', key: 's:wall', x: x0 - 4, y: top + 6, w: SW + 8, h: h + 8, tone: 'muted' });
		return fit(items);
	}
};

const QW = 56;

/** Queues: a row with a front and a back; popleft leaves from the front. */
export const queuePlugin: VizPlugin = {
	id: 'queue',
	label: 'Queue',
	kinds: ['object'],
	matches(ctx) {
		const n = subjectNode(ctx);
		const m = methodsOf(ctx);
		if (n?.type === 'deque') return 0.8;
		if (isList(n) && n?.type === 'list' && (m.has('popleft') || (m.has('pop') && m.has('append') && m.has('insert')))) return 0.6;
		if (isList(n) && n?.type === 'list') return 0.05;
		return 0;
	},
	draw(ctx) {
		const ref = subjectRef(ctx)!;
		const vals = subjectNode(ctx)?.items ?? [];
		const x0 = 70;
		const y0 = 34;
		const items: Item[] = [title('t', 8, 14, subjectNames(ctx).join(' = '))];
		const gone = leaving(ctx);
		if (gone?.end === 'front') items.push({ kind: 'box', key: `q:gone`, x: x0 - QW - 8, y: y0, w: QW - 6, h: 38, text: cellText(ctx.step, gone.val), tone: 'ghost', badge: 'left' });
		vals.slice(0, 14).forEach((v, i) => {
			const t = toneFor(ctx, ref, i);
			items.push({ kind: 'box', key: `q:${i}`, x: x0 + i * QW, y: y0, w: QW - 6, h: 38, text: cellText(ctx.step, v), tone: t.tone ?? 'base', badge: t.badge === 'new' ? 'joined' : t.badge });
		});
		items.push({ kind: 'text', key: 'q:front', x: x0, y: y0 + 56, text: vals.length === 1 ? 'front = back' : 'front', tone: 'muted', size: 11 });
		const end = x0 + Math.max(1, Math.min(vals.length, 14)) * QW - 6;
		if (vals.length !== 1) items.push({ kind: 'text', key: 'q:back', x: end, y: y0 + 56, text: vals.length > 14 ? `back (+${vals.length - 14})` : 'back', tone: 'muted', size: 11, anchor: 'end' });
		if (!vals.length) items.push({ kind: 'text', key: 'q:empty', x: x0, y: y0 + 24, text: 'empty', tone: 'muted' });
		return fit(items);
	}
};
