import type { VizContext, VizPlugin } from '../plugin';
import { fit, type Item } from '../scene';
import { labelsFor } from '../draw';
import { isRef, nodeLabel } from '../../model/state';
import type { Step } from '../../model/types';

const NW = 54;
const NH = 38;
const GAP = 40;
const LANE = 110;

const nextOf = (step: Step, ref: string, f: string) => {
	const v = step.heap[ref]?.fields?.[f];
	return isRef(v) ? v.ref : undefined;
};

/** Chains of nodes at one step: start at nodes nothing points to, follow next. */
function chains(step: Step, refs: string[]): string[][] {
	const set = new Set(refs);
	const pointed = new Set<string>();
	for (const r of refs) {
		const n = nextOf(step, r, 'next');
		if (n && set.has(n)) pointed.add(n);
	}
	const out: string[][] = [];
	const seen = new Set<string>();
	const starts = refs.filter((r) => !pointed.has(r)).concat(refs);
	for (const s of starts) {
		if (seen.has(s)) continue;
		const chain: string[] = [];
		let cur: string | undefined = s;
		while (cur && set.has(cur) && !seen.has(cur)) {
			seen.add(cur);
			chain.push(cur);
			cur = nextOf(step, cur, 'next');
		}
		out.push(chain);
	}
	return out;
}

/** Slots from the whole run: a node keeps the place it had when first seen, so arrows move, not nodes. */
function slots(ctx: VizContext, cls: string) {
	return ctx.run.once(`ll:slots:${cls}`, () => {
		const slot = new Map<string, { lane: number; col: number }>();
		const used = new Set<string>();
		ctx.trace.steps.forEach((step, i) => {
			const subj = ctx.run.subjectsAt(i).find((s) => s.kind === 'nodes' && s.cls === cls);
			if (!subj || subj.kind !== 'nodes') return;
			const cs = chains(step, subj.refs);
			cs.forEach((chain, lane) => {
				chain.forEach((r, col) => {
					if (slot.has(r)) return;
					// prefer the slot right after the node before it
					const before = col > 0 ? slot.get(chain[col - 1]) : undefined;
					let l = before ? before.lane : lane;
					let c = before ? before.col + 1 : col;
					while (used.has(`${l}:${c}`)) {
						if (before) l += 1;
						else c += 1;
					}
					slot.set(r, { lane: l, col: c });
					used.add(`${l}:${c}`);
				});
			});
		});
		return slot;
	});
}

function orderSlots(step: Step, refs: string[]) {
	const slot = new Map<string, { lane: number; col: number }>();
	chains(step, refs)
		.sort((a, b) => b.length - a.length)
		.forEach((chain, lane) => chain.forEach((r, col) => slot.set(r, { lane, col })));
	return slot;
}

/** Linked lists (and the list inside an LRU cache): nodes and arrows, both ways when there is a prev. */
export const linkedListPlugin: VizPlugin = {
	id: 'linkedlist',
	label: 'Linked list',
	kinds: ['nodes'],
	matches(ctx) {
		if (ctx.subject.kind !== 'nodes') return 0;
		const n = ctx.step.heap[ctx.subject.refs[0]];
		return n?.fields && 'next' in n.fields && !('left' in n.fields) ? 0.9 : 0;
	},
	draw(ctx) {
		if (ctx.subject.kind !== 'nodes') return fit([]);
		const step = ctx.step;
		// Singly linked: every node keeps one place for the whole run, so a reversal shows arrows
		// turning round. Doubly linked (an LRU list): nodes sit in list order, so a node that is
		// used glides to the front.
		const doubly = ctx.subject.refs.some((r) => step.heap[r]?.fields && 'prev' in step.heap[r].fields!);
		const sl = doubly ? orderSlots(step, ctx.subject.refs) : slots(ctx, ctx.subject.cls);
		const items: Item[] = [];
		const lanes = new Set<number>();
		const pos = (r: string) => {
			const s = sl.get(r) ?? { lane: 0, col: 0 };
			lanes.add(s.lane);
			return { x: 20 + s.col * (NW + GAP), y: 40 + s.lane * LANE };
		};
		const refs = ctx.subject.refs;
		const cells = ctx.changes.cells;
		for (const r of refs) {
			const p = pos(r);
			const changed = cells.get(r);
			const labels = labelsFor(step, r);
			items.push({
				kind: 'box',
				key: `n:${r}`,
				x: p.x,
				y: p.y,
				w: NW,
				h: NH,
				text: nodeLabel(step, r),
				tone: changed?.size ? 'changed' : labels.length ? 'current' : 'base',
				badge: changed?.size ? 'changed' : undefined
			});
			labels.forEach((l, k) => {
				items.push({ kind: 'pointer', key: `lbl:${l}`, x: p.x + NW / 2, y: p.y, text: l, dir: 'down', level: k, tone: ctx.changes.vars.has(l) ? 'changed' : 'current' });
			});
			for (const f of ['next', 'prev'] as const) {
				const v = step.heap[r]?.fields?.[f];
				if (v === undefined) continue;
				const t = isRef(v) ? v.ref : undefined;
				const isChanged = !!changed?.has(f);
				if (!t) {
					if (f === 'next') items.push({ kind: 'text', key: `null:${r}`, x: p.x + NW + 8, y: p.y + NH / 2 + 4, text: '∅', tone: isChanged ? 'changed' : 'muted', size: 14 });
					continue;
				}
				const q = pos(t);
				const forward = q.x > p.x && q.y === p.y && q.x - p.x === NW + GAP;
				const yOff = f === 'next' ? NH / 2 - 6 : NH / 2 + 6;
				if (forward && f === 'next') {
					items.push({ kind: 'arrow', key: `e:${r}:${f}`, x1: p.x + NW, y1: p.y + yOff, x2: q.x, y2: q.y + yOff, tone: isChanged ? 'changed' : 'base', head: true });
				} else if (f === 'prev' && q.x < p.x && p.x - q.x === NW + GAP && q.y === p.y) {
					items.push({ kind: 'arrow', key: `e:${r}:${f}`, x1: p.x, y1: p.y + yOff, x2: q.x + NW, y2: q.y + yOff, tone: isChanged ? 'changed' : 'muted', head: true, thin: true });
				} else {
					// backwards or skipping: a curved arrow (this is how a cycle shows)
					const below = f === 'next' ? 1 : -1;
					items.push({
						kind: 'arrow',
						key: `e:${r}:${f}`,
						x1: p.x + NW / 2,
						y1: below > 0 ? p.y + NH : p.y,
						x2: q.x + NW / 2,
						y2: below > 0 ? q.y + NH : q.y,
						bend: below * (26 + Math.min(40, Math.abs(q.x - p.x) / 8)),
						tone: isChanged ? 'changed' : f === 'prev' ? 'muted' : 'base',
						head: true,
						thin: f === 'prev',
						label: q.x <= p.x && f === 'next' && q.y === p.y ? 'cycle' : undefined
					});
				}
			}
		}
		const s = fit(items, 16, 200, 80);
		s.note = refs.some((r) => step.heap[r]?.fields && 'prev' in step.heap[r].fields!) ? 'top arrows: next · bottom arrows: prev' : undefined;
		return s;
	}
};

export { chains };
