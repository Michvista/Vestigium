// The spec's tracer tests, for TypeScript, plus LeetCode handling.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detect, run } from '../runtime.mjs';

const items = (step, name) => {
	const v = step.stack.at(-1).vars[name];
	return step.heap[v.ref].items.map((x) => x.v);
};

test('nums=[3,1,2] then nums[0]=9: the step whose ran is 2 shows [9, 1, 2]', () => {
	const r = run('let nums = [3, 1, 2];\nnums[0] = 9;\nlet x = 1;\n');
	assert.equal(r.error, null);
	const s = r.steps.find((x) => x.ran === 2);
	assert.deepEqual(items(s, 'nums'), [9, 1, 2]);
});

test('while (true) i++ ends with step_limit and still has the steps it recorded', () => {
	const r = run('let i = 0;\nwhile (true) {\n    i++;\n}\n');
	assert.equal(r.error, 'step_limit');
	assert.equal(r.steps.length, 2000);
	assert.ok(r.steps.at(-1).stack[0].vars.i.v > 500);
});

test('recursive factorial of 4 reaches a stack depth of 5, counting the main script', () => {
	const r = run('function fact(n: number): number {\n    if (n <= 1) return 1;\n    return n * fact(n - 1);\n}\nconsole.log(fact(4));\n');
	assert.equal(r.error, null);
	assert.equal(Math.max(...r.steps.map((s) => s.stack.length)), 5);
	assert.equal(r.stdout, '24\n');
	const ret = r.steps.filter((s) => s.event === 'return' && s.stack.at(-1).fn === 'fact').map((s) => s.value.v);
	assert.deepEqual(ret, [1, 2, 6, 24]);
});

test('a linked list with a cycle does not hang', () => {
	const r = run('const a = new ListNode(1);\nconst b = new ListNode(2, a);\na.next = b;\nlet x = 0;\n');
	assert.equal(r.error, null);
	const last = r.steps.at(-1);
	const a = last.heap[last.stack[0].vars.a.ref];
	assert.equal(a.type, 'ListNode');
	assert.equal(a.fields.next.ref, last.stack[0].vars.b.ref);
});

test('[1,null,2,3] builds node 1 with right child 2, whose left child is 3', () => {
	const code = 'function f(root: TreeNode | null): number {\n    return root!.right!.left!.val;\n}\n';
	const r = run(code, detect(code), { root: '[1,null,2,3]' });
	assert.equal(r.error, null);
	assert.equal(r.stdout.trim(), '3');
	const s = r.steps[0];
	const root = s.heap[s.stack.at(-1).vars.root.ref];
	assert.equal(root.fields.val.v, 1);
	assert.deepEqual(root.fields.left, { v: null });
});

test('a list containing Infinity becomes valid JSON', () => {
	const r = run('const a = [1, Infinity, -Infinity, NaN, 0.5];\nlet x = 1;\n');
	const text = JSON.stringify(r);
	assert.doesNotThrow(() => JSON.parse(text));
	assert.deepEqual(items(r.steps.at(-1), 'a'), [1, 'inf', '-inf', 'nan', '0.5']);
});

test('reading a field of a missing item marks line 2 with the TypeError', () => {
	const r = run('const x = [new ListNode(1)];\nconst y = x[5].val;\n');
	assert.match(r.error, /^TypeError/);
	const exc = r.steps.find((s) => s.event === 'exception');
	assert.equal(exc.ran, 2);
});

test('a syntax error is reported with its line', () => {
	const r = run('let x = 1;\nlet y = (;\n');
	assert.equal(r.syntaxError.line, 2);
});

test('a made-up class with odd field names gets its fields', () => {
	const r = run('class Zorp { qq = 1; wib: Zorp | null = null; }\nconst a = new Zorp();\na.wib = new Zorp();\nlet z = 0;\n');
	const s = r.steps.at(-1);
	const a = s.heap[s.stack[0].vars.a.ref];
	assert.equal(a.type, 'Zorp');
	assert.deepEqual(Object.keys(a.fields), ['qq', 'wib']);
	assert.ok('ref' in a.fields.wib);
});

test('LeetCode functions: the entry is the one nobody else calls, and void returns print the first argument', () => {
	const code = 'function swap(a: number[], i: number, j: number) {\n    [a[i], a[j]] = [a[j], a[i]];\n}\nfunction reverseString(s: string[]): void {\n    let l = 0, r = s.length - 1;\n    while (l < r) swap(s, l++, r--);\n}\n';
	const info = detect(code);
	assert.equal(info.method, 'reverseString');
	const r = run(code, info, { s: '["h","e","l","l","o"]' });
	assert.equal(r.error, null);
	assert.equal(r.stdout.trim(), '["o","l","l","e","h"]');
});

test('ListNode in, ListNode out', () => {
	const code = 'function reverseList(head: ListNode | null): ListNode | null {\n    let prev: ListNode | null = null;\n    while (head) {\n        const next = head.next;\n        head.next = prev;\n        prev = head;\n        head = next;\n    }\n    return prev;\n}\n';
	const r = run(code, detect(code), { head: '[1,2,3]' });
	assert.equal(r.stdout.trim(), '[3,2,1]');
});

test('design problems: operations and arguments', () => {
	const code = 'class MinStack {\n    private s: number[] = [];\n    private m: number[] = [];\n    push(x: number): void {\n        this.s.push(x);\n        this.m.push(this.m.length ? Math.min(x, this.m[this.m.length - 1]) : x);\n    }\n    pop(): void { this.s.pop(); this.m.pop(); }\n    top(): number { return this.s[this.s.length - 1]; }\n    getMin(): number { return this.m[this.m.length - 1]; }\n}\n';
	const info = detect(code);
	assert.equal(info.mode, 'design');
	const r = run(code, info, { operations: '["MinStack","push","push","push","getMin","pop","top","getMin"]', arguments: '[[],[-2],[0],[-3],[],[],[],[]]' });
	assert.equal(r.error, null);
	assert.equal(r.stdout.trim(), '[null,null,null,null,-3,null,0,-2]');
	assert.ok(r.steps.some((s) => s.stack.at(-1).vars.this));
});

test('MinPriorityQueue is a heap list, and its variable is known as a heap', () => {
	const code = 'function findKthLargest(nums: number[], k: number): number {\n    const pq = new MinPriorityQueue<number>();\n    for (const n of nums) {\n        pq.enqueue(n);\n        if (pq.size() > k) pq.dequeue();\n    }\n    return pq.front()!;\n}\n';
	const r = run(code, detect(code), { nums: '[3,2,1,5,6,4]', k: '2' });
	assert.equal(r.error, null);
	assert.equal(r.stdout.trim(), '5');
	assert.deepEqual(r.analysis.heaps, ['pq']);
	const s = r.steps.at(-1);
	assert.equal(s.heap[s.stack.at(-1).vars.pq.ref].type, 'list');
});

test('analysis: index variables, binary-search mids, conditions and DP cells', () => {
	const code = 'function search(nums: number[], target: number): number {\n    let lo = 0, hi = nums.length - 1;\n    while (lo <= hi) {\n        const mid = Math.floor((lo + hi) / 2);\n        if (nums[mid] === target) return mid;\n        else if (nums[mid] < target) lo = mid + 1;\n        else hi = mid - 1;\n    }\n    return -1;\n}\n';
	const r = run(code, detect(code), { nums: '[-1,0,3,5,9,12]', target: '5' });
	assert.equal(r.stdout.trim(), '3');
	assert.deepEqual(r.analysis.mids, [{ mid: 'mid', lo: 'lo', hi: 'hi' }]);
	assert.deepEqual(r.analysis.indexVars.nums, ['mid']);
	assert.equal(r.analysis.conds['3'].kind, 'while');
	assert.equal(r.analysis.conds['6'].kind, 'elif');
	const dp = run('function climb(n: number): number {\n    const dp = new Array(n + 1).fill(0);\n    dp[0] = 1; dp[1] = 1;\n    for (let i = 2; i <= n; i++) dp[i] = dp[i - 1] + dp[i - 2];\n    return dp[n];\n}\n', null, { n: '5' });
	assert.deepEqual(dp.analysis.dpLike, ['dp']);
	assert.deepEqual(dp.analysis.lines['4'].dp, ['dp']);
});
