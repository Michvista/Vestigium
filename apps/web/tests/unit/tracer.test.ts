// The tests listed in SPEC.md, run against the tracer inside Pyodide.
import { beforeAll, describe, expect, it } from 'vitest';
import { boot, run } from './pyodide';
import { isRef } from '../../src/lib/model/state';

beforeAll(boot);

const items = (t: ReturnType<typeof run>, i: number, name: string) => {
	const s = t.steps[i];
	const v = s.stack[s.stack.length - 1].vars[name];
	return isRef(v) ? s.heap[v.ref].items!.map((x) => ('v' in x ? x.v : null)) : null;
};

describe('tracer (spec tests)', () => {
	it('nums=[3,1,2] then nums[0]=9: the step whose ran is 2 shows [9, 1, 2]', () => {
		const t = run('nums=[3,1,2]\nnums[0]=9\n');
		const i = t.steps.findIndex((s) => s.ran === 2);
		expect(items(t, i, 'nums')).toEqual([9, 1, 2]);
	});

	it('while True: i += 1 ends with step_limit and still has its steps', () => {
		const t = run('i = 0\nwhile True:\n    i += 1\n');
		expect(t.error).toBe('step_limit');
		expect(t.steps.length).toBe(2000);
	});

	it('recursive factorial of 4 reaches a stack depth of 5, counting the main script', () => {
		const t = run('def f(n):\n    if n <= 1:\n        return 1\n    return n * f(n - 1)\nprint(f(4))\n');
		expect(Math.max(...t.steps.map((s) => s.stack.length))).toBe(5);
		expect(t.stdout).toBe('24\n');
	});

	it('a linked list with a cycle does not hang', () => {
		const t = run('class N:\n    def __init__(self, v):\n        self.v = v\n        self.next = None\na = N(1)\nb = N(2)\na.next = b\nb.next = a\nx = 1\n');
		expect(t.error).toBeNull();
		expect(t.steps.length).toBeGreaterThan(5);
	});

	it('[1,null,2,3] builds node 1 with right child 2, whose left child is 3', () => {
		const src = 'class Solution:\n    def f(self, root: Optional[TreeNode]) -> int:\n        return root.right.left.val\n';
		const t = run(src, { root: '[1,null,2,3]' });
		expect(t.stdout.trim()).toBe('3');
		const first = t.steps.find((s) => s.stack.some((f) => f.fn === 'f'))!;
		const root = first.stack[first.stack.length - 1].vars.root;
		expect(isRef(root)).toBe(true);
		const node = first.heap[(root as { ref: string }).ref];
		expect(node.fields!.left).toEqual({ v: null });
	});

	it('a list containing float("inf") becomes valid JSON', () => {
		const t = run("x = [float('inf'), 1.5]\ny = 1\n");
		const s = t.steps[t.steps.length - 1];
		const ref = (s.stack[0].vars.x as { ref: string }).ref;
		expect(s.heap[ref].items![0]).toEqual({ v: 'inf' });
	});

	it('x=[1] then x[5] marks line 2 and shows the IndexError', () => {
		const t = run('x=[1]\nx[5]\n');
		const exc = t.steps.find((s) => s.event === 'exception')!;
		expect(exc.ran).toBe(2);
		expect(exc.error).toMatch(/IndexError/);
		expect(t.error).toMatch(/IndexError/);
	});

	it('syntax errors come back with their line before tracing starts', () => {
		const t = run('x = 1\ny = (\n') as unknown as { syntaxError: { line: number } };
		expect(t.syntaxError.line).toBe(2);
	});
});
