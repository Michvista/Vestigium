// Acceptance check, automated as far as it can be: "Paste one of your own solutions from ten
// different topics, unchanged, and all ten play". These are ten ordinary LeetCode submissions
// written the way people write them (Optional[...] hints, nested helpers, self.state,
// collections, functools), not shaped for Vestigium. Each must run, print the right answer
// and draw at least one structure picture on every sampled step.
import { beforeAll, describe, expect, it } from 'vitest';
import { boot, run } from './pyodide';
import { RunCache } from '../../src/lib/viz/run';
import { buildPanels } from '../../src/lib/viz/choose';

beforeAll(boot);

interface Pasted {
	topic: string;
	code: string;
	inputs: Record<string, string>;
	answer: string;
	/** A plugin id that must be chosen automatically on some step. */
	picture: string;
	/** The topic table lists this picture under "Show as" instead of choosing it. */
	offered?: boolean;
}

const pasted: Pasted[] = [
	{
		topic: 'Sliding window',
		code: `class Solution:
    def lengthOfLongestSubstring(self, s: str) -> int:
        last = {}
        best = start = 0
        for i, ch in enumerate(s):
            if ch in last and last[ch] >= start:
                start = last[ch] + 1
            last[ch] = i
            best = max(best, i - start + 1)
        return best
`,
		inputs: { s: '"abcabcbb"' },
		answer: '3',
		picture: 'hashmap'
	},
	{
		topic: 'Trees (Optional hints, nested helper)',
		code: `# Definition for a binary tree node.
# class TreeNode:
#     def __init__(self, val=0, left=None, right=None):
#         self.val = val
#         self.left = left
#         self.right = right
class Solution:
    def maxDepth(self, root: Optional[TreeNode]) -> int:
        def dfs(node):
            if not node:
                return 0
            return 1 + max(dfs(node.left), dfs(node.right))
        return dfs(root)
`,
		inputs: { root: '[3,9,20,null,null,15,7]' },
		answer: '3',
		picture: 'bintree'
	},
	{
		topic: 'Linked lists (dummy head)',
		code: `class Solution:
    def mergeTwoLists(self, list1: Optional[ListNode], list2: Optional[ListNode]) -> Optional[ListNode]:
        dummy = tail = ListNode()
        while list1 and list2:
            if list1.val < list2.val:
                tail.next, list1 = list1, list1.next
            else:
                tail.next, list2 = list2, list2.next
            tail = tail.next
        tail.next = list1 or list2
        return dummy.next
`,
		inputs: { list1: '[1,2,4]', list2: '[1,3,4]' },
		answer: '[1,1,2,3,4,4]',
		picture: 'linkedlist'
	},
	{
		topic: 'Stacks',
		code: `class Solution:
    def isValid(self, s: str) -> bool:
        pairs = {')': '(', ']': '[', '}': '{'}
        stack = []
        for c in s:
            if c in pairs:
                if not stack or stack.pop() != pairs[c]:
                    return False
            else:
                stack.append(c)
        return not stack
`,
		inputs: { s: '"([{}])"' },
		answer: 'true',
		picture: 'stack'
	},
	{
		topic: 'Heaps with collections.Counter',
		code: `class Solution:
    def topKFrequent(self, nums: List[int], k: int) -> List[int]:
        count = Counter(nums)
        heap = []
        for n, c in count.items():
            heapq.heappush(heap, (c, n))
            if len(heap) > k:
                heapq.heappop(heap)
        return sorted(n for c, n in heap)
`,
		inputs: { nums: '[1,1,1,2,2,3]', k: '2' },
		answer: '[1,2]',
		picture: 'heap'
	},
	{
		topic: 'Graphs, BFS on a grid with self state',
		code: `class Solution:
    def orangesRotting(self, grid: List[List[int]]) -> int:
        self.rows, self.cols = len(grid), len(grid[0])
        q = deque()
        fresh = 0
        for r in range(self.rows):
            for c in range(self.cols):
                if grid[r][c] == 2:
                    q.append((r, c))
                elif grid[r][c] == 1:
                    fresh += 1
        minutes = 0
        while q and fresh:
            for _ in range(len(q)):
                r, c = q.popleft()
                for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nr, nc = r + dr, c + dc
                    if 0 <= nr < self.rows and 0 <= nc < self.cols and grid[nr][nc] == 1:
                        grid[nr][nc] = 2
                        fresh -= 1
                        q.append((nr, nc))
            minutes += 1
        return minutes if fresh == 0 else -1
`,
		inputs: { grid: '[[2,1,1],[1,1,0],[0,1,1]]' },
		answer: '4',
		picture: 'grid'
	},
	{
		topic: 'Dynamic programming with functools.cache',
		code: `class Solution:
    def climbStairs(self, n: int) -> int:
        @cache
        def ways(i):
            if i <= 1:
                return 1
            return ways(i - 1) + ways(i - 2)
        return ways(n)
`,
		inputs: { n: '5' },
		answer: '8',
		picture: 'calltree'
	},
	{
		topic: 'Dynamic programming, bottom-up table',
		code: `class Solution:
    def longestCommonSubsequence(self, text1: str, text2: str) -> int:
        m, n = len(text1), len(text2)
        dp = [[0] * (n + 1) for _ in range(m + 1)]
        for i in range(m - 1, -1, -1):
            for j in range(n - 1, -1, -1):
                if text1[i] == text2[j]:
                    dp[i][j] = 1 + dp[i + 1][j + 1]
                else:
                    dp[i][j] = max(dp[i + 1][j], dp[i][j + 1])
        return dp[0][0]
`,
		inputs: { text1: '"abcde"', text2: '"ace"' },
		answer: '3',
		picture: 'dp'
	},
	{
		topic: 'Backtracking',
		code: `class Solution:
    def permute(self, nums: List[int]) -> List[List[int]]:
        res = []
        def backtrack(path, used):
            if len(path) == len(nums):
                res.append(path[:])
                return
            for i in range(len(nums)):
                if used[i]:
                    continue
                used[i] = True
                path.append(nums[i])
                backtrack(path, used)
                path.pop()
                used[i] = False
        backtrack([], [False] * len(nums))
        return res
`,
		inputs: { nums: '[1,2,3]' },
		answer: '[[1,2,3],[1,3,2],[2,1,3],[2,3,1],[3,1,2],[3,2,1]]',
		picture: 'calltree'
	},
	{
		topic: 'Intervals with a lambda sort',
		code: `class Solution:
    def eraseOverlapIntervals(self, intervals: List[List[int]]) -> int:
        intervals.sort(key=lambda x: x[1])
        removed, end = 0, float('-inf')
        for s, e in intervals:
            if s >= end:
                end = e
            else:
                removed += 1
        return removed
`,
		inputs: { intervals: '[[1,2],[2,3],[3,4],[1,3]]' },
		answer: '1',
		picture: 'intervals',
		offered: true
	}
];

describe('ten pasted solutions from ten topics play unchanged', () => {
	it('covers ten different topics', () => {
		expect(new Set(pasted.map((p) => p.topic)).size).toBe(10);
	});

	for (const p of pasted) {
		it(p.topic, () => {
			const t = run(p.code, p.inputs);
			expect(t.error, p.topic).toBeNull();
			expect(t.stdout.trim()).toBe(p.answer);
			expect(t.steps.length).toBeGreaterThan(5);
			const cache = new RunCache(t);
			const ids = new Set<string>();
			const offered = new Set<string>();
			for (let i = 0; i < t.steps.length; i += Math.max(1, Math.floor(t.steps.length / 80))) {
				const panels = buildPanels(cache, i, {}, []);
				expect(panels.length).toBeGreaterThan(0);
				for (const panel of panels) {
					expect(panel.scene.width).toBeGreaterThan(0);
					ids.add(panel.plugin.id);
					for (const o of panel.options) offered.add(o.id);
				}
			}
			if (p.offered) expect([...offered], `${p.topic} offers its picture`).toContain(p.picture);
			else expect([...ids], `${p.topic} picks its picture by itself`).toContain(p.picture);
		});
	}
});
