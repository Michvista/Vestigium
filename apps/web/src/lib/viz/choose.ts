import type { Subject } from '../model/subjects';
import type { VizContext, VizPlugin } from './plugin';
import { plugins } from './plugins';
import type { RunCache } from './run';
import { emptyScene, type Scene } from './scene';

export interface Panel {
	subject: Subject;
	plugin: VizPlugin;
	/** Everything "Show as" may offer for this subject. */
	options: { id: string; label: string; auto: boolean }[];
	scene: Scene;
	lastChange: number;
}

export function subjectsFor(run: RunCache, index: number): Subject[] {
	const out = [...run.subjectsAt(index)];
	if (run.trace.analysis.recursive.length) out.push({ kind: 'calls', key: 'calls', name: 'calls' });
	out.push({ kind: 'vars', key: 'vars', name: 'variables' });
	return out;
}

export function contextFor(run: RunCache, index: number, subject: Subject): VizContext {
	const steps = run.trace.steps;
	return { trace: run.trace, index, step: steps[index], previous: index > 0 ? steps[index - 1] : undefined, subject, changes: run.changesAt(index), run };
}

export function pick(ctx: VizContext, pref?: string): { plugin: VizPlugin; options: Panel['options'] } {
	const scored: { p: VizPlugin; s: number }[] = [];
	for (const p of plugins) {
		if (!p.kinds.includes(ctx.subject.kind)) continue;
		let s = 0;
		try {
			s = p.matches(ctx);
		} catch {
			s = 0;
		}
		if (s > 0) scored.push({ p, s });
	}
	const auto = scored.filter((x) => !x.p.offerOnly).sort((a, b) => b.s - a.s);
	const options = [...scored].sort((a, b) => b.s - a.s).map((x) => ({ id: x.p.id, label: x.p.label, auto: !x.p.offerOnly }));
	const chosen = (pref && scored.find((x) => x.p.id === pref)?.p) || auto[0]?.p || plugins[plugins.length - 1];
	return { plugin: chosen, options };
}

function lastChangeOf(run: RunCache, index: number, s: Subject): number {
	for (let i = index; i >= Math.max(0, index - 400); i--) {
		const ch = run.changesAt(i);
		if (s.kind === 'object' && ch.touched.has(s.ref)) return i;
		if (s.kind === 'nodes' && s.refs.some((r) => ch.touched.has(r))) return i;
		if (s.kind === 'text' && ch.vars.has(s.name)) return i;
		if (s.kind === 'calls' && (ch.kind === 'call' || ch.kind === 'return')) return i;
		if (s.kind === 'vars' && ch.vars.size) return i;
	}
	return -1;
}

export function buildPanels(run: RunCache, index: number, prefs: Record<string, string>, pinned: string[]): Panel[] {
	if (!run.trace.steps.length) return [];
	const panels: Panel[] = [];
	for (const subject of subjectsFor(run, index)) {
		const ctx = contextFor(run, index, subject);
		const { plugin, options } = pick(ctx, prefs[subject.key]);
		let scene: Scene;
		try {
			scene = plugin.draw(ctx);
		} catch (e) {
			console.error(`picture ${plugin.id} failed`, e);
			scene = emptyScene(`could not draw this as ${plugin.label}`);
		}
		// The panel header already names the structure; a plugin's own title (key 't') would repeat it.
		scene = { ...scene, items: scene.items.filter((it) => it.key !== 't') };
		panels.push({ subject, plugin, options, scene, lastChange: lastChangeOf(run, index, subject) });
	}
	const pinRank = (p: Panel) => {
		const i = pinned.indexOf(p.subject.key);
		return i < 0 ? Infinity : i;
	};
	const base = new Map(panels.map((p, i) => [p.subject.key, i]));
	return panels.sort((a, b) => {
		const pa = pinRank(a);
		const pb = pinRank(b);
		if (pa !== pb) return pa - pb;
		if (a.subject.kind === 'vars' || b.subject.kind === 'vars') return a.subject.kind === 'vars' ? 1 : -1;
		if (a.lastChange !== b.lastChange) return b.lastChange - a.lastChange;
		return base.get(a.subject.key)! - base.get(b.subject.key)!;
	});
}
