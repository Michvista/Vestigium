// Topic coverage: every example runs and picks the expected picture, or offers it under "Show as".
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { boot, examplesDir, run } from './pyodide';
import { RunCache } from '../../src/lib/viz/run';
import { buildPanels, contextFor, pick, subjectsFor } from '../../src/lib/viz/choose';
import { buildCalls } from '../../src/lib/viz/plugins/calltree';
import { isRef } from '../../src/lib/model/state';
import type { Trace } from '../../src/lib/model/types';

beforeAll(boot);

interface Example {
	slug: string;
	file: string;
	inputs: Record<string, string>;
	expect: Record<string, string>;
	offer?: Record<string, string>;
}

const examples: Example[] = JSON.parse(readFileSync(join(examplesDir, 'examples.json'), 'utf8'));
const source = (e: Example) => readFileSync(join(examplesDir, 'py', e.file), 'utf8');

function choices(trace: Trace) {
	const run = new RunCache(trace);
	const chosen = new Map<string, Set<string>>();
	const offered = new Map<string, Set<string>>();
	for (let i = 0; i < trace.steps.length; i++) {
		for (const s of subjectsFor(run, i)) {
			const ctx = contextFor(run, i, s);
			const { plugin, options } = pick(ctx);
			(chosen.get(s.key) ?? chosen.set(s.key, new Set()).get(s.key)!).add(plugin.id);
			for (const o of options) (offered.get(s.key) ?? offered.set(s.key, new Set()).get(s.key)!).add(o.id);
		}
	}
	return { run, chosen, offered };
}

describe('every example in the topic table', () => {
	for (const ex of examples) {
		it(`${ex.slug} runs and picks the expected picture`, () => {
			const t = run(source(ex), ex.inputs);
			expect(t.error, `error in ${ex.slug}`).toBeNull();
			expect(t.steps.length).toBeGreaterThan(3);
			const { run: cache, chosen, offered } = choices(t);
			for (const [key, plugin] of Object.entries(ex.expect)) {
				expect([...(chosen.get(key) ?? [])], `${ex.slug}: ${key}`).toContain(plugin);
			}
			for (const [key, plugin] of Object.entries(ex.offer ?? {})) {
				expect([...(offered.get(key) ?? [])], `${ex.slug}: offer ${key}`).toContain(plugin);
			}
			// every step draws without throwing, and never blank
			for (let i = 0; i < t.steps.length; i += Math.max(1, Math.floor(t.steps.length / 60))) {
				const panels = buildPanels(cache, i, {}, []);
				expect(panels.length).toBeGreaterThan(0);
				for (const p of panels) expect(p.scene.width).toBeGreaterThan(0);
			}
		});
	}
});

describe('topic specifics', () => {
	const ex = (slug: string) => examples.find((e) => e.slug === slug)!;

	it('heapq.heappush on a list shows the tree and the list with the same values', () => {
		const t = run('import heapq\nh = []\nfor x in [5, 3, 8, 1]:\n    heapq.heappush(h, x)\n');
		const cache = new RunCache(t);
		const i = t.steps.length - 1;
		const panel = buildPanels(cache, i, {}, []).find((p) => p.subject.key === 'var:h')!;
		expect(panel.plugin.id).toBe('heap');
		const tree = panel.scene.items.filter((x) => x.kind === 'box' && x.key.startsWith('h:n:')).map((x) => (x as { text: string }).text);
		const list = panel.scene.items.filter((x) => x.kind === 'box' && x.key.startsWith('hl:cell:')).map((x) => (x as { text: string }).text);
		expect(tree).toEqual(['1', '3', '8', '5']);
		expect(list).toEqual(tree);
	});

	it('Coin Change lights the earlier cells used for each new cell', () => {
		const e = ex('coin-change');
		const t = run(source(e), e.inputs);
		const cache = new RunCache(t);
		const writes = t.steps.map((_, i) => i).filter((i) => t.steps[i].ran === 8);
		expect(writes.length).toBeGreaterThan(5);
		for (const i of writes) {
			const ch = cache.changesAt(i);
			const dpRef = [...ch.uses.keys()][0];
			const use = ch.uses.get(dpRef)![0];
			// dp[a] = min(dp[a], dp[a - c] + 1): the cell a - c is read, and lit
			expect(use.from.length).toBeGreaterThan(0);
			for (const f of use.from) expect(ch.reads.get(dpRef)?.has(f)).toBe(true);
			expect(use.from.every((f) => (f as number) < (use.to as number))).toBe(true);
		}
	});

	it('Subsets of [1,2,3] draws 8 results in the call tree', () => {
		const e = ex('subsets');
		const t = run(source(e), e.inputs);
		const calls = buildCalls(t.steps);
		const results = calls.flatMap((c) => c.results);
		expect(results.length).toBe(8);
		expect(t.stdout.trim()).toBe('[[1,2,3],[1,2],[1,3],[1],[2,3],[2],[3],[]]');
	});

	it('Dijkstra shows the graph, heap and distances together', () => {
		const e = ex('dijkstra');
		const t = run(source(e), e.inputs);
		const cache = new RunCache(t);
		const i = t.steps.findIndex((s) => s.ran === 18);
		const ids = buildPanels(cache, i, {}, []).map((p) => `${p.subject.key}=${p.plugin.id}`);
		expect(ids).toEqual(expect.arrayContaining(['var:graph=graph', 'var:heap=heap', 'var:dist=hashmap']));
		expect(t.stdout.trim()).toBe('2');
	});

	it('a made-up class with odd field names still gets boxes and arrows', () => {
		const t = run('class Zorp:\n    def __init__(self, q):\n        self.q = q\n        self.blip = None\nz = Zorp(1)\nz.blip = Zorp(2)\nz.blip.blip = z\ndone = 1\n');
		const cache = new RunCache(t);
		const panel = buildPanels(cache, t.steps.length - 1, {}, []).find((p) => p.subject.kind === 'nodes')!;
		expect(panel.plugin.id).toBe('objects');
		expect(panel.scene.items.filter((x) => x.kind === 'box').length).toBe(2);
		expect(panel.scene.items.filter((x) => x.kind === 'arrow').length).toBe(2);
	});

	it('binary search shows left, mid and right under the array', () => {
		const e = ex('binary-search');
		const t = run(source(e), e.inputs);
		const cache = new RunCache(t);
		const i = t.steps.findIndex((s) => s.ran === 5);
		const panel = buildPanels(cache, i, {}, []).find((p) => p.subject.key === 'var:nums')!;
		const ptrs = panel.scene.items.filter((x) => x.kind === 'pointer').map((x) => (x as { text: string }).text).sort();
		expect(ptrs).toEqual(['left', 'mid', 'right']);
	});

	it('what changed: pointer moves, dict memory and conditions read like sentences', () => {
		const e = ex('two-sum');
		const t = run(source(e), e.inputs);
		const cache = new RunCache(t);
		const sentences = t.steps.map((_, i) => cache.changesAt(i).sentence);
		expect(sentences).toContain('`seen` now remembers 2 at index 0');
		expect(sentences.some((s) => /`need in seen` was (true|false)/.test(s))).toBe(true);
		const b = ex('binary-search');
		const bt = run(source(b), b.inputs);
		const bc = new RunCache(bt);
		expect(bt.steps.map((_, i) => bc.changesAt(i).sentence)).toContain('`left` moved from 0 to 3');
	});

	it('step back ten times and the state is exactly what it was', () => {
		const e = ex('bubble-sort');
		const t = run(source(e), e.inputs);
		const a = new RunCache(t);
		const at = 40;
		const before = JSON.stringify(buildPanels(a, at, {}, []).map((p) => p.scene));
		for (let i = at + 10; i >= at; i--) buildPanels(a, i, {}, []);
		expect(JSON.stringify(buildPanels(a, at, {}, []).map((p) => p.scene))).toBe(before);
	});

	it('invert binary tree: nodes keep their keys while they swap sides', () => {
		const e = ex('invert-tree');
		const t = run(source(e), e.inputs);
		const cache = new RunCache(t);
		const posOf = (i: number) => {
			const p = buildPanels(cache, i, {}, []).find((x) => x.subject.key === 'nodes:TreeNode')!;
			return new Map(p.scene.items.filter((x) => x.kind === 'box').map((x) => [x.key, (x as { x: number }).x]));
		};
		const start = t.steps.findIndex((_, i) => cache.subjectsAt(i).some((x) => x.key === 'nodes:TreeNode'));
		const first = posOf(start);
		const last = posOf(t.steps.length - 1);
		expect([...first.keys()].sort()).toEqual([...last.keys()].sort());
		const moved = [...first.keys()].filter((k) => first.get(k) !== last.get(k));
		expect(moved.length).toBe(6); // every node but the root changes side
		void isRef;
	});
});
