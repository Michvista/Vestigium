// TypeScript solutions, written the way LeetCode's TypeScript answers usually are, must play
// and pick the same pictures as their Python versions.
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM without types
import { detect, run } from '../../../../packages/tstrace/runtime.mjs';
import { RunCache } from '../../src/lib/viz/run';
import { buildPanels } from '../../src/lib/viz/choose';
import { computeChanges } from '../../src/lib/model/diff';
import type { Trace } from '../../src/lib/model/types';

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
		code: `function search(nums: number[], target: number): number {
    let left = 0, right = nums.length - 1;
    while (left <= right) {
        const mid = Math.floor((left + right) / 2);
        if (nums[mid] === target) return mid;
        if (nums[mid] < target) left = mid + 1;
        else right = mid - 1;
    }
    return -1;
}`,
		inputs: { nums: '[-1,0,3,5,9,12]', target: '5' },
		answer: '3',
		picture: 'array'
	},
	{
		topic: 'Hash map',
		code: `function twoSum(nums: number[], target: number): number[] {
    const seen = new Map<number, number>();
    for (let i = 0; i < nums.length; i++) {
        if (seen.has(target - nums[i])) return [seen.get(target - nums[i])!, i];
        seen.set(nums[i], i);
    }
    return [];
}`,
		inputs: { nums: '[2,7,11,15]', target: '9' },
		answer: '[0,1]',
		picture: 'hashmap'
	},
	{
		topic: 'Stack',
		code: `function isValid(s: string): boolean {
    const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
    const stack: string[] = [];
    for (const c of s) {
        if (c in pairs) {
            if (stack.pop() !== pairs[c]) return false;
        } else stack.push(c);
    }
    return stack.length === 0;
}`,
		inputs: { s: '"([]{})"' },
		answer: 'true',
		picture: 'stack'
	},
	{
		topic: 'Linked list',
		code: `function reverseList(head: ListNode | null): ListNode | null {
    let prev: ListNode | null = null;
    let cur = head;
    while (cur) {
        const next = cur.next;
        cur.next = prev;
        prev = cur;
        cur = next;
    }
    return prev;
}`,
		inputs: { head: '[1,2,3,4]' },
		answer: '[4,3,2,1]',
		picture: 'linkedlist'
	},
	{
		topic: 'Tree recursion',
		code: `function invertTree(root: TreeNode | null): TreeNode | null {
    if (root === null) return null;
    [root.left, root.right] = [invertTree(root.right), invertTree(root.left)];
    return root;
}`,
		inputs: { root: '[4,2,7,1,3,6,9]' },
		answer: '[4,7,2,9,6,3,1]',
		picture: 'bintree'
	},
	{
		topic: 'Heap (MinPriorityQueue)',
		code: `function findKthLargest(nums: number[], k: number): number {
    const heap = new MinPriorityQueue<number>();
    for (const n of nums) {
        heap.enqueue(n);
        if (heap.size() > k) heap.dequeue();
    }
    return heap.front()!;
}`,
		inputs: { nums: '[3,2,1,5,6,4]', k: '2' },
		answer: '5',
		picture: 'heap'
	},
	{
		topic: 'Grid BFS',
		code: `function numIslands(grid: string[][]): number {
    let count = 0;
    const rows = grid.length, cols = grid[0].length;
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            if (grid[r][c] !== '1') continue;
            count++;
            const queue: number[][] = [[r, c]];
            grid[r][c] = '0';
            while (queue.length) {
                const [x, y] = queue.shift()!;
                for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                    const nx = x + dx, ny = y + dy;
                    if (nx >= 0 && ny >= 0 && nx < rows && ny < cols && grid[nx][ny] === '1') {
                        grid[nx][ny] = '0';
                        queue.push([nx, ny]);
                    }
                }
            }
        }
    }
    return count;
}`,
		inputs: { grid: '[["1","1","0"],["0","1","0"],["0","0","1"]]' },
		answer: '2',
		picture: 'grid'
	},
	{
		topic: 'Dynamic programming',
		code: `function coinChange(coins: number[], amount: number): number {
    const dp = new Array(amount + 1).fill(Infinity);
    dp[0] = 0;
    for (let a = 1; a <= amount; a++) {
        for (const c of coins) {
            if (c <= a) dp[a] = Math.min(dp[a], dp[a - c] + 1);
        }
    }
    return dp[amount] === Infinity ? -1 : dp[amount];
}`,
		inputs: { coins: '[1,2,5]', amount: '6' },
		answer: '2',
		picture: 'dp'
	},
	{
		topic: 'Backtracking',
		code: `function subsets(nums: number[]): number[][] {
    const res: number[][] = [];
    const path: number[] = [];
    function dfs(i: number) {
        if (i === nums.length) {
            res.push([...path]);
            return;
        }
        path.push(nums[i]);
        dfs(i + 1);
        path.pop();
        dfs(i + 1);
    }
    dfs(0);
    return res;
}`,
		inputs: { nums: '[1,2,3]' },
		answer: '[[1,2,3],[1,2],[1,3],[1],[2,3],[2],[3],[]]',
		picture: 'calltree'
	},
	{
		topic: 'Design class (LRU cache)',
		code: `class LRUCache {
    private cap: number;
    private map = new Map<number, number>();
    constructor(capacity: number) {
        this.cap = capacity;
    }
    get(key: number): number {
        if (!this.map.has(key)) return -1;
        const v = this.map.get(key)!;
        this.map.delete(key);
        this.map.set(key, v);
        return v;
    }
    put(key: number, value: number): void {
        this.map.delete(key);
        this.map.set(key, value);
        if (this.map.size > this.cap) this.map.delete(this.map.keys().next().value!);
    }
}`,
		inputs: { operations: '["LRUCache","put","put","get","put","get","put","get","get","get"]', arguments: '[[2],[1,1],[2,2],[1],[3,3],[2],[4,4],[1],[3],[4]]' },
		answer: '[null,null,null,1,null,-1,null,-1,3,4]',
		picture: 'hashmap'
	}
];

describe('TypeScript solutions play and pick their pictures', () => {
	for (const c of cases) {
		it(c.topic, () => {
			const t = run(c.code, detect(c.code), c.inputs) as Trace & { syntaxError?: unknown; inputError?: unknown };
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
		});
	}

	it('binary search sentences name the pointers moving', () => {
		const t = run(cases[0].code, detect(cases[0].code), cases[0].inputs) as Trace;
		const sentences = t.steps.map((_, i) => computeChanges(t.steps, i, t.analysis).sentence);
		expect(sentences.some((s) => /left.*moved from 0 to 3/.test(s))).toBe(true);
	});
});
