// The extension's Python side, tested without VS Code: the same messages the webview sends.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { PyBridge } = require('../out/bridge.js');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const live = [];
test.afterEach(() => {
	for (const b of live.splice(0)) b.dispose();
});

// Kotlin keeps its compiler here (downloaded on first use); the web and tracer tests share it.
const storage = process.env.KOTLIN_STORAGE ?? join(root, '..', '..', 'packages', 'kttrace', '.cache');

function harness() {
	const waits = [];
	const bridge = new PyBridge(root, (m) => {
		for (const w of [...waits]) if (w.match(m)) { waits.splice(waits.indexOf(w), 1); w.resolve(m); }
	}, { storage });
	live.push(bridge);
	const next = (match, ms = 60_000) =>
		new Promise((resolve, reject) => {
			waits.push({ match, resolve });
			setTimeout(() => reject(new Error('timed out waiting')), ms).unref();
		});
	return { bridge, next };
}

const run = async ({ bridge, next }, wid, id, source, inputs = {}) => {
	const done = next((m) => m.wid === wid && m.data?.id === id && m.data.type !== 'started');
	bridge.handle({ type: 'py', wid, msg: { type: 'run', id, source, inputs, maxSteps: 2000 } });
	return (await done).data;
};

test('loads Python and answers a Solution run with a trace', async () => {
	const h = harness();
	h.bridge.handle({ type: 'py-start', wid: 1 });
	const ready = h.next((m) => m.data?.type === 'ready');
	h.bridge.handle({ type: 'py', wid: 1, msg: { type: 'load' } });
	await ready;
	const code = 'class Solution:\n    def twoSum(self, nums: List[int], target: int) -> List[int]:\n        seen = {}\n        for i, n in enumerate(nums):\n            if target - n in seen:\n                return [seen[target - n], i]\n            seen[n] = i\n';
	const out = await run(h, 1, 1, code, { nums: '[2,7,11,15]', target: '9' });
	assert.equal(out.type, 'result');
	assert.equal(out.out.error, null);
	assert.equal(out.out.stdout.trim(), '[0,1]');
	assert.ok(out.out.steps.length > 5);
});

test('deep recursion fits in the worker thread', async () => {
	const h = harness();
	// About 700 frames deep before the step limit stops it: no RecursionError, no crash.
	const out = await run(h, 2, 1, 'def f(n):\n    return 0 if n == 0 else 1 + f(n - 1)\nprint(f(700))\n');
	assert.equal(out.type, 'result');
	assert.ok(out.out.error === null || out.out.error === 'step_limit', String(out.out.error));
	const depth = Math.max(...out.out.steps.map((s) => s.stack.length));
	assert.ok(depth > 500, `reached depth ${depth}`);
	const small = await run(h, 2, 2, 'def f(n):\n    return 0 if n == 0 else 1 + f(n - 1)\nprint(f(200))\n');
	assert.equal(small.out.stdout.trim(), '200');
});

test('an endless loop can be killed and a new worker runs straight after', async () => {
	const h = harness();
	const started = h.next((m) => m.wid === 3 && m.data?.type === 'started');
	h.bridge.handle({ type: 'py', wid: 3, msg: { type: 'run', id: 1, source: 'while True:\n    try:\n        while True:\n            pass\n    except:\n        pass\n', inputs: {}, maxSteps: 2000 } });
	await started;
	h.bridge.handle({ type: 'py-kill', wid: 3 });
	const out = await run(h, 4, 1, 'print(6 * 7)\n');
	assert.equal(out.out.stdout.trim(), '42');
});

test('TypeScript runs in the same worker without loading Python', async () => {
	const h = harness();
	const code = 'function twoSum(nums: number[], target: number): number[] {\n    const seen = new Map<number, number>();\n    for (let i = 0; i < nums.length; i++) {\n        if (seen.has(target - nums[i])) return [seen.get(target - nums[i])!, i];\n        seen.set(nums[i], i);\n    }\n    return [];\n}\n';
	const done = h.next((m) => m.wid === 5 && m.data?.id === 1 && m.data.type !== 'started');
	const t0 = Date.now();
	h.bridge.handle({ type: 'py', wid: 5, msg: { type: 'run', id: 1, source: code, inputs: { nums: '[2,7,11,15]', target: '9' }, maxSteps: 2000, lang: 'typescript' } });
	const out = (await done).data;
	assert.equal(out.type, 'result');
	assert.equal(out.out.error, null);
	assert.equal(out.out.stdout.trim(), '[0,1]');
	assert.equal(out.out.info.method, 'twoSum');
	assert.ok(Date.now() - t0 < 5000, 'no Pyodide start-up');
});

test('a TypeScript loop whose catch swallows the step limit can be killed too', async () => {
	const h = harness();
	const started = h.next((m) => m.wid === 6 && m.data?.type === 'started');
	h.bridge.handle({ type: 'py', wid: 6, msg: { type: 'run', id: 1, source: 'while (true) {\n    try {\n        while (true) {}\n    } catch {}\n}\n', inputs: {}, maxSteps: 2000, lang: 'typescript' } });
	await started;
	h.bridge.handle({ type: 'py-kill', wid: 6 });
	const out = await run(h, 7, 1, 'print(6 * 7)\n');
	assert.equal(out.out.stdout.trim(), '42');
});

let jdk = true;
try {
	(await import('../worker/kttrace/kotlin.mjs')).findJdk();
} catch {
	jdk = false;
}
const javaProcs = () => {
	const r = spawnSync('pgrep', ['-f', `vestigium\\.(Trace|Compile).*${storage.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`], { encoding: 'utf8' });
	return r.stdout.split('\n').filter(Boolean).length;
};

test('Kotlin compiles once, then runs a Solution with LeetCode input', { skip: !jdk && 'no JDK 17+', timeout: 180_000 }, async () => {
	const h = harness();
	const code = 'class Solution {\n    fun twoSum(nums: IntArray, target: Int): IntArray {\n        val seen = HashMap<Int, Int>()\n        for (i in nums.indices) {\n            val need = target - nums[i]\n            if (need in seen) return intArrayOf(seen[need]!!, i)\n            seen[nums[i]] = i\n        }\n        return intArrayOf()\n    }\n}\n';
	const done = h.next((m) => m.wid === 7 && m.data?.id === 1 && m.data.type !== 'started', 180_000);
	h.bridge.handle({ type: 'py', wid: 7, msg: { type: 'run', id: 1, source: code, inputs: { nums: '[2,7,11,15]', target: '9' }, maxSteps: 2000, lang: 'kotlin' } });
	const out = (await done).data;
	assert.equal(out.type, 'result', JSON.stringify(out).slice(0, 300));
	assert.equal(out.out.error, null);
	assert.equal(out.out.stdout, '[0,1]\n');
	assert.equal(out.out.info.lang, 'kotlin');
	assert.ok(out.out.steps.some((s) => s.stack.at(-1).vars.seen));
});

test('killing a Kotlin run also ends its Java processes', { skip: (!jdk || process.platform === 'win32') && 'no JDK 17+', timeout: 180_000 }, async () => {
	const h = harness();
	const started = h.next((m) => m.wid === 8 && m.data?.type === 'started', 180_000);
	h.bridge.handle({ type: 'py', wid: 8, msg: { type: 'run', id: 1, source: `fun main() {\n    Thread.sleep(60_000)\n}\n// ${Date.now()}: new text, so it compiles and the compiler is running too\n`, inputs: {}, maxSteps: 2000, lang: 'kotlin' } });
	await started;
	await new Promise((r) => setTimeout(r, 1500));
	assert.ok(javaProcs() >= 2, 'the compiler and the tracer are running');
	h.bridge.handle({ type: 'py-kill', wid: 8 });
	const until = Date.now() + 15_000;
	while (javaProcs() > 0 && Date.now() < until) await new Promise((r) => setTimeout(r, 250));
	assert.equal(javaProcs(), 0);
});
