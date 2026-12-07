import type { VizContext } from '../plugin';
import type { HeapNode, Val } from '../../model/types';
import { isRef, num, scalar } from '../../model/state';

/** The heap object behind an 'object' subject. */
export function subjectNode(ctx: VizContext): HeapNode | undefined {
	const s = ctx.subject;
	return s.kind === 'object' ? ctx.step.heap[s.ref] : undefined;
}

export const subjectRef = (ctx: VizContext) => (ctx.subject.kind === 'object' ? ctx.subject.ref : undefined);
export const subjectNames = (ctx: VizContext) =>
	ctx.subject.kind === 'object' || ctx.subject.kind === 'nodes' ? ctx.subject.names : ctx.subject.kind === 'text' ? [ctx.subject.name] : [];

export const isList = (n?: HeapNode) => !!n && (n.type === 'list' || n.type === 'tuple');
export const isScalarList = (n?: HeapNode) => isList(n) && (n!.items ?? []).every((v) => !isRef(v));
export const isNumberList = (n?: HeapNode) => isList(n) && (n!.items ?? []).every((v) => num(v) !== undefined && typeof scalar(v) !== 'boolean');

export function rows(ctx: VizContext, n?: HeapNode): HeapNode[] | undefined {
	if (!isList(n) || !n!.items?.length) return undefined;
	const out: HeapNode[] = [];
	for (const v of n!.items!) {
		if (!isRef(v)) return undefined;
		const r = ctx.step.heap[v.ref];
		if (!isList(r)) return undefined;
		out.push(r!);
	}
	return out;
}

/** List of equal-length lists. */
export function isGrid(ctx: VizContext, n?: HeapNode): boolean {
	const r = rows(ctx, n);
	if (!r || r.length < 1) return false;
	const w = r[0].items?.length ?? 0;
	return w > 0 && r.every((x) => (x.items?.length ?? -1) === w && x.items!.every((v) => !isRef(v)));
}

/** Last segment of a dotted name: self.parent -> parent. */
export const leaf = (name: string) => name.split('.').pop() ?? name;

export const methodsOf = (ctx: VizContext) => {
	const m = new Set<string>();
	for (const n of subjectNames(ctx)) for (const x of ctx.trace.analysis.methods[n] ?? []) m.add(x);
	return m;
};

export const valsOf = (n?: HeapNode): Val[] => n?.items ?? [];
