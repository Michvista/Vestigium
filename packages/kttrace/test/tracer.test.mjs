// The spec's tracer tests, for Kotlin, plus LeetCode handling. Needs a JDK 17+; the Kotlin compiler
// is downloaded once into .cache (or KOTLIN_STORAGE). Without a JDK the run tests are skipped.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { analyze, detect } from '../analyze.mjs';
import { createKotlin, findJdk, firstError, withImports } from '../kotlin.mjs';

let skip = false;
try {
	findJdk();
} catch (e) {
	skip = 'no JDK 17+: ' + e.message.slice(0, 60);
}
const kotlin = createKotlin({ storage: process.env.KOTLIN_STORAGE ?? fileURLToPath(new URL('../.cache', import.meta.url)) });
after(() => kotlin.dispose());
const run = (code, inputs = {}, max = 2000) => kotlin.run(code, detect(code), inputs, max);
const T = { skip, timeout: 120_000 };

const items = (step, name) => {
	const v = step.stack.at(-1).vars[name];
	return step.heap[v.ref].items.map((x) => x.v);
};

test('nums=[3,1,2] then nums[0]=9: the step whose ran is 3 shows [9, 1, 2]', T, async () => {
	const r = await run('fun main() {\n    val nums = intArrayOf(3, 1, 2)\n    nums[0] = 9\n    val x = 1\n}\n');
	assert.equal(r.error, null);
	const s = r.steps.find((x) => x.ran === 3);
	assert.deepEqual(items(s, 'nums'), [9, 1, 2]);
});

test('while (true) i++ ends with step_limit and still has the steps it recorded', T, async () => {
	const r = await run('fun main() {\n    var i = 0\n    while (true) {\n        i++\n    }\n}\n');
	assert.equal(r.error, 'step_limit');
	assert.equal(r.steps.length, 2000);
	assert.ok(r.steps.at(-1).stack[0].vars.i.v > 500);
});

test('recursive factorial of 4 reaches a stack depth of 5, counting main', T, async () => {
	const r = await run('fun fact(n: Int): Int {\n    if (n <= 1) return 1\n    return n * fact(n - 1)\n}\n\nfun main() {\n    println(fact(4))\n}\n');
	assert.equal(r.error, null);
	assert.equal(Math.max(...r.steps.map((s) => s.stack.length)), 5);
	assert.equal(r.stdout, '24\n');
	const ret = r.steps.filter((s) => s.event === 'return' && s.stack.at(-1).fn === 'fact').map((s) => s.value.v);
	assert.deepEqual(ret, [1, 2, 6, 24]);
});

test('a linked list with a cycle does not hang', T, async () => {
	const r = await run('fun main() {\n    val a = ListNode(1)\n    val b = ListNode(2)\n    b.next = a\n    a.next = b\n    val x = 0\n}\n');
	assert.equal(r.error, null);
	const last = r.steps.at(-1);
	const a = last.heap[last.stack[0].vars.a.ref];
	assert.equal(a.type, 'ListNode');
	assert.equal(a.fields.next.ref, last.stack[0].vars.b.ref);
});

test('[1,null,2,3] builds node 1 with right child 2, whose left child is 3', T, async () => {
	const r = await run('class Solution {\n    fun f(root: TreeNode?): Int {\n        return root!!.`val`\n    }\n}\n', { root: '[1,null,2,3]' });
	const s = r.steps[0];
	const root = s.heap[s.stack[0].vars.root.ref];
	assert.equal(root.fields.val.v, 1);
	assert.equal(root.fields.left.v, null);
	const right = s.heap[root.fields.right.ref];
	assert.equal(right.fields.val.v, 2);
	assert.equal(s.heap[right.fields.left.ref].fields.val.v, 3);
});

test('floats and infinity arrive as Python-style strings', T, async () => {
	const r = await run('fun main() {\n    val xs = doubleArrayOf(1.5, Double.POSITIVE_INFINITY)\n    val y = 0\n}\n');
	const s = r.steps.at(-1);
	assert.deepEqual(items(s, 'xs'), ['1.5', 'inf']);
});

test('an index out of range marks its line with the exception', T, async () => {
	const r = await run('fun main() {\n    val xs = IntArray(2)\n    xs[5] = 1\n}\n');
	assert.match(r.error, /ArrayIndexOutOfBoundsException/);
	const s = r.steps.find((x) => x.event === 'exception');
	assert.equal(s.ran, 3);
	assert.match(s.error, /Index 5 out of bounds/);
});

test('a compile error is reported with its line and column', T, async () => {
	const r = await kotlin.run('fun main() {\n    val x: Int = "no"\n}\n');
	assert.equal(r.syntaxError.line, 2);
	assert.ok(r.syntaxError.col > 0 && r.syntaxError.col < 30);
});

test('LeetCode: the entry method is the one nobody else calls, and Unit returns print the first argument', T, async () => {
	const code = 'class Solution {\n    fun rotate(nums: IntArray, k: Int) {\n        repeat(k) { step(nums) }\n    }\n    private fun step(nums: IntArray) {\n        val last = nums[nums.size - 1]\n        for (i in nums.size - 1 downTo 1) nums[i] = nums[i - 1]\n        nums[0] = last\n    }\n}\n';
	assert.equal(detect(code).method, 'rotate');
	const r = await run(code, { nums: '[1,2,3,4]', k: '1' });
	assert.equal(r.error, null);
	assert.equal(r.stdout, '[4,1,2,3]\n');
});

test('ListNode in, ListNode out; strings and booleans print as JSON', T, async () => {
	const r = await run('class Solution {\n    fun middleNode(head: ListNode?): ListNode? {\n        var slow = head\n        var fast = head\n        while (fast?.next != null) {\n            slow = slow!!.next\n            fast = fast.next!!.next\n        }\n        return slow\n    }\n}\n', { head: '[1,2,3,4,5]' });
	assert.equal(r.stdout, '[3,4,5]\n');
	const s = await run('class Solution {\n    fun f(s: String, b: Boolean): String = s + b\n}\n', { s: '"ab"', b: 'true' });
	assert.equal(s.stdout, '"abtrue"\n');
});

test('design problems: operations and arguments', T, async () => {
	const code = 'class MinStack {\n    private val stack = ArrayList<Int>()\n    private val mins = ArrayList<Int>()\n    fun push(x: Int) {\n        stack.add(x)\n        mins.add(if (mins.isEmpty()) x else minOf(x, mins.last()))\n    }\n    fun pop() {\n        stack.removeAt(stack.size - 1)\n        mins.removeAt(mins.size - 1)\n    }\n    fun top(): Int = stack.last()\n    fun getMin(): Int = mins.last()\n}\n';
	const info = detect(code);
	assert.equal(info.mode, 'design');
	assert.equal(info.className, 'MinStack');
	const r = await kotlin.run(code, info, { operations: '["MinStack","push","push","push","getMin","pop","top","getMin"]', arguments: '[[],[-2],[0],[-3],[],[],[],[]]' });
	assert.equal(r.error, null);
	assert.equal(r.stdout, '[null,null,null,null,-3,null,0,-2]\n');
	// class fields are reached through `this`
	const s = r.steps.at(-1);
	const self = s.heap[s.stack.at(-1).vars.this.ref];
	assert.equal(self.type, 'MinStack');
	assert.equal(s.heap[self.fields.stack.ref].type, 'list');
});

test('bad input is reported against its parameter', T, async () => {
	const code = 'class Solution {\n    fun f(nums: IntArray): Int = nums.size\n}\n';
	const a = await run(code, { nums: '[1,2' });
	assert.equal(a.inputError.param, 'nums');
	const b = await run(code, { nums: '["x"]' });
	assert.equal(b.inputError.param, 'nums');
	assert.match(b.inputError.msg, /expected a number/);
});

test('PriorityQueue is a heap list, and its variable is known as a heap', T, async () => {
	const code = 'class Solution {\n    fun f(nums: IntArray): Int {\n        val pq = PriorityQueue<Int>()\n        for (n in nums) pq.add(n)\n        return pq.poll()\n    }\n}\n';
	const r = await run(code, { nums: '[5,1,3]' });
	assert.equal(r.stdout, '1\n');
	assert.deepEqual(r.analysis.heaps, ['pq']);
	const s = r.steps.findLast((x) => x.stack.at(-1).vars.pq && x.heap[x.stack.at(-1).vars.pq.ref].size === 3);
	assert.deepEqual(items(s, 'pq'), [1, 5, 3]);
});

test('variables captured by a lambda show their value, not a Ref box', T, async () => {
	const r = await run('fun main() {\n    var total = 0\n    listOf(1, 2, 3).forEach { total += it }\n    println(total)\n}\n');
	assert.equal(r.stdout, '6\n');
	assert.equal(r.steps.at(-1).stack[0].vars.total.v, 6);
});

// ------------------------------------------------------------------ no JDK needed

test('analysis: index variables, binary-search mids, conditions and DP cells', () => {
	const code = 'class Solution {\n    fun search(nums: IntArray, target: Int): Int {\n        var lo = 0\n        var hi = nums.size - 1\n        while (lo <= hi) {\n            val mid = lo + (hi - lo) / 2\n            if (nums[mid] == target) return mid\n            else if (nums[mid] < target) lo = mid + 1\n            else hi = mid - 1\n        }\n        val dp = IntArray(5)\n        for (i in 2..4) dp[i] = dp[i - 1] + dp[i - 2]\n        return -1\n    }\n}\n';
	const a = analyze(code);
	assert.deepEqual(a.indexVars.nums, ['mid']);
	assert.deepEqual(a.mids, [{ mid: 'mid', lo: 'lo', hi: 'hi' }]);
	assert.equal(a.conds['5'].kind, 'while');
	assert.equal(a.conds['7'].text, 'nums[mid] == target');
	assert.equal(a.conds['8'].kind, 'elif');
	assert.deepEqual(a.dpLike, ['dp']);
	assert.deepEqual(a.loops, [5, 12]);
	assert.deepEqual(a.params.search, ['nums', 'target']);
});

test('analysis: class properties used without this. are this.x', () => {
	const a = analyze('class LRUCache(private val capacity: Int) {\n    private val map = HashMap<Int, Int>()\n    fun get(key: Int): Int {\n        return map[key] ?: -1\n    }\n}\n');
	assert.deepEqual(a.indexVars['this.map'], ['key']);
});

test('detect: a Solution class, top-level functions, main, and design classes', () => {
	assert.equal(detect('class Solution {\n    fun a(x: Int): Int = b(x)\n    fun b(x: Int): Int = x\n}\n').method, 'a');
	const f = detect('fun twoSum(nums: IntArray, target: Int): IntArray = intArrayOf()\n');
	assert.equal(f.mode, 'solution');
	assert.deepEqual(f.params, [{ name: 'nums', annotation: 'IntArray' }, { name: 'target', annotation: 'Int' }]);
	assert.equal(detect('fun main() {\n    println(1)\n}\n').mode, 'script');
	const d = detect('class Trie() {\n    fun insert(word: String) {}\n    fun search(word: String): Boolean = false\n}\n');
	assert.deepEqual([d.mode, d.className, d.methods], ['design', 'Trie', ['insert', 'search']]);
});

test('imports LeetCode adds go on line 1, so line numbers stay put', () => {
	const w = withImports('class Solution {\n    fun f(): Int {\n        val pq = PriorityQueue<Int>()\n        return max(1, 2)\n    }\n}\n');
	assert.match(w.text.split('\n')[0], /^import java\.util\.PriorityQueue; import kotlin\.math\.\*; class Solution \{$/);
	assert.equal(w.text.split('\n').length, 7);
	assert.deepEqual(firstError('/x/solution.kt:1:60: error: boom\n', w), { line: 1, col: 60 - w.shift, msg: 'boom' });
});
