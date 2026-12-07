// Kotlin solutions, written the way LeetCode's Kotlin answers usually are, must play and pick the
// same pictures as their Python versions. Needs a JDK 17+; the Kotlin compiler is downloaded once
// into packages/kttrace/.cache (or KOTLIN_STORAGE). Without a JDK these tests are skipped.
import { afterAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM without types
import { createKotlin, findJdk } from '../../../../packages/kttrace/kotlin.mjs';
import { RunCache } from '../../src/lib/viz/run';
import { buildPanels } from '../../src/lib/viz/choose';
import { computeChanges } from '../../src/lib/model/diff';
import type { Trace } from '../../src/lib/model/types';
import { fileURLToPath } from 'node:url';

let jdk = true;
try {
	findJdk();
} catch {
	jdk = false;
}
const storage = process.env.KOTLIN_STORAGE ?? fileURLToPath(new URL('../../../../packages/kttrace/.cache', import.meta.url));
const kotlin = createKotlin({ storage });
afterAll(() => kotlin.dispose());

interface Case {
	topic: string;
	code: string;
	inputs: Record<string, string>;
	answer: string;
	picture: string;
}

const cases: Case[] = [
	{
		topic: 'Binary search',
		code: `class Solution {
    fun search(nums: IntArray, target: Int): Int {
        var left = 0
        var right = nums.size - 1
        while (left <= right) {
            val mid = (left + right) / 2
            if (nums[mid] == target) return mid
            if (nums[mid] < target) left = mid + 1
            else right = mid - 1
        }
        return -1
    }
}`,
		inputs: { nums: '[-1,0,3,5,9,12]', target: '5' },
		answer: '3',
		picture: 'array'
	},
	{
		topic: 'Hash map',
		code: `class Solution {
    fun twoSum(nums: IntArray, target: Int): IntArray {
        val seen = HashMap<Int, Int>()
        for (i in nums.indices) {
            val need = target - nums[i]
            if (need in seen) return intArrayOf(seen[need]!!, i)
            seen[nums[i]] = i
        }
        return intArrayOf()
    }
}`,
		inputs: { nums: '[2,7,11,15]', target: '9' },
		answer: '[0,1]',
		picture: 'hashmap'
	},
	{
		topic: 'Stack',
		code: `class Solution {
    fun isValid(s: String): Boolean {
        val pairs = mapOf(')' to '(', ']' to '[', '}' to '{')
        val stack = ArrayDeque<Char>()
        for (c in s) {
            if (c in pairs) {
                if (stack.isEmpty() || stack.removeLast() != pairs[c]) return false
            } else {
                stack.addLast(c)
            }
        }
        return stack.isEmpty()
    }
}`,
		inputs: { s: '"([{}])"' },
		answer: 'true',
		picture: 'stack'
	},
	{
		topic: 'Linked list',
		code: `/**
 * Example:
 * var li = ListNode(5)
 * var v = li.\`val\`
 * Definition for singly-linked list.
 * class ListNode(var \`val\`: Int) {
 *     var next: ListNode? = null
 * }
 */
class Solution {
    fun reverseList(head: ListNode?): ListNode? {
        var prev: ListNode? = null
        var cur = head
        while (cur != null) {
            val next = cur.next
            cur.next = prev
            prev = cur
            cur = next
        }
        return prev
    }
}`,
		inputs: { head: '[1,2,3,4,5]' },
		answer: '[5,4,3,2,1]',
		picture: 'linkedlist'
	},
	{
		topic: 'Tree recursion',
		code: `class Solution {
    fun maxDepth(root: TreeNode?): Int {
        if (root == null) return 0
        return 1 + maxOf(maxDepth(root.left), maxDepth(root.right))
    }
}`,
		inputs: { root: '[3,9,20,null,null,15,7]' },
		answer: '3',
		picture: 'bintree'
	},
	{
		topic: 'Heap (PriorityQueue)',
		code: `class Solution {
    fun findKthLargest(nums: IntArray, k: Int): Int {
        val heap = PriorityQueue<Int>()
        for (n in nums) {
            heap.offer(n)
            if (heap.size > k) heap.poll()
        }
        return heap.peek()
    }
}`,
		inputs: { nums: '[3,2,1,5,6,4]', k: '2' },
		answer: '5',
		picture: 'heap'
	},
	{
		topic: 'Grid BFS',
		code: `class Solution {
    fun orangesRotting(grid: Array<IntArray>): Int {
        val rows = grid.size
        val cols = grid[0].size
        val q = ArrayDeque<Pair<Int, Int>>()
        var fresh = 0
        for (r in 0 until rows) {
            for (c in 0 until cols) {
                if (grid[r][c] == 2) q.addLast(r to c)
                else if (grid[r][c] == 1) fresh++
            }
        }
        var minutes = 0
        val dirs = arrayOf(intArrayOf(1, 0), intArrayOf(-1, 0), intArrayOf(0, 1), intArrayOf(0, -1))
        while (q.isNotEmpty() && fresh > 0) {
            repeat(q.size) {
                val (r, c) = q.removeFirst()
                for (d in dirs) {
                    val nr = r + d[0]
                    val nc = c + d[1]
                    if (nr in 0 until rows && nc in 0 until cols && grid[nr][nc] == 1) {
                        grid[nr][nc] = 2
                        fresh--
                        q.addLast(nr to nc)
                    }
                }
            }
            minutes++
        }
        return if (fresh == 0) minutes else -1
    }
}`,
		inputs: { grid: '[[2,1,1],[1,1,0],[0,1,1]]' },
		answer: '4',
		picture: 'grid'
	},
	{
		topic: 'Dynamic programming',
		code: `class Solution {
    fun longestCommonSubsequence(text1: String, text2: String): Int {
        val m = text1.length
        val n = text2.length
        val dp = Array(m + 1) { IntArray(n + 1) }
        for (i in m - 1 downTo 0) {
            for (j in n - 1 downTo 0) {
                if (text1[i] == text2[j]) dp[i][j] = 1 + dp[i + 1][j + 1]
                else dp[i][j] = maxOf(dp[i + 1][j], dp[i][j + 1])
            }
        }
        return dp[0][0]
    }
}`,
		inputs: { text1: '"abcde"', text2: '"ace"' },
		answer: '3',
		picture: 'dp'
	},
	{
		topic: 'Backtracking',
		code: `class Solution {
    fun subsets(nums: IntArray): List<List<Int>> {
        val res = mutableListOf<List<Int>>()
        val path = mutableListOf<Int>()
        fun backtrack(start: Int) {
            res.add(path.toList())
            for (i in start until nums.size) {
                path.add(nums[i])
                backtrack(i + 1)
                path.removeAt(path.size - 1)
            }
        }
        backtrack(0)
        return res
    }
}`,
		inputs: { nums: '[1,2,3]' },
		answer: '[[],[1],[1,2],[1,2,3],[1,3],[2],[2,3],[3]]',
		picture: 'calltree'
	},
	{
		topic: 'Design class (LRU cache)',
		code: `class LRUCache(private val capacity: Int) {
    private val map = LinkedHashMap<Int, Int>()

    fun get(key: Int): Int {
        val v = map.remove(key) ?: return -1
        map[key] = v
        return v
    }

    fun put(key: Int, value: Int) {
        map.remove(key)
        map[key] = value
        if (map.size > capacity) map.remove(map.keys.first())
    }
}`,
		inputs: { operations: '["LRUCache","put","put","get","put","get","put","get","get","get"]', arguments: '[[2],[1,1],[2,2],[1],[3,3],[2],[4,4],[1],[3],[4]]' },
		answer: '[null,null,null,1,null,-1,null,-1,3,4]',
		picture: 'hashmap'
	}
];

async function play(c: Case) {
	return (await kotlin.run(c.code, kotlin.detect(c.code), c.inputs)) as Trace & { syntaxError?: unknown; inputError?: unknown };
}

describe.skipIf(!jdk)('Kotlin solutions play and pick their pictures', () => {
	for (const c of cases) {
		it(c.topic, async () => {
			const t = await play(c);
			expect(t.syntaxError ?? t.inputError ?? t.error ?? null, c.topic).toBeNull();
			expect(t.stdout.trim()).toBe(c.answer);
			const cache = new RunCache(t);
			const ids = new Set<string>();
			for (let i = 0; i < t.steps.length; i += Math.max(1, Math.floor(t.steps.length / 80))) {
				const panels = buildPanels(cache, i, {}, []);
				expect(panels.length).toBeGreaterThan(0);
				for (const p of panels) {
					expect(p.scene.width).toBeGreaterThan(0);
					ids.add(p.plugin.id);
				}
				computeChanges(t.steps, i, t.analysis);
			}
			expect([...ids], `${c.topic} picks its picture`).toContain(c.picture);
		}, 120_000);
	}

	it('binary search sentences name the pointers moving', async () => {
		const t = await play(cases[0]);
		const sentences = t.steps.map((_, i) => computeChanges(t.steps, i, t.analysis).sentence);
		expect(sentences.some((s) => /left.*moved from 0 to 3/.test(s))).toBe(true);
	}, 120_000);

	it('a compile error points at its line', async () => {
		const out = (await kotlin.run('class Solution {\n    fun f(x: Int): Int {\n        return y\n    }\n}\n', null, { x: '1' })) as { syntaxError?: { line: number } };
		expect(out.syntaxError?.line).toBe(3);
	}, 120_000);
});
