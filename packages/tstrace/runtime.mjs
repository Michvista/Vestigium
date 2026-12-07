// Runs instrumented TypeScript in a fresh vm context and records the same steps the Python
// tracer does: { event, ran, next, stack, heap, stdout, value?, error? }.
// The host kills the whole worker if a run takes too long (a catch {} can swallow the step limit).
import vm from 'node:vm';
import { formatWithOptions } from 'node:util';
import { analyze, detect, instrument, syntaxError } from './instrument.mjs';

/** LeetCode's TypeScript environment: list and tree nodes, priority queues and a queue. */
const PRELUDE = `
class ListNode {
	constructor(val, next) { this.val = val === undefined ? 0 : val; this.next = next === undefined ? null : next; }
}
class TreeNode {
	constructor(val, left, right) { this.val = val === undefined ? 0 : val; this.left = left === undefined ? null : left; this.right = right === undefined ? null : right; }
}
class PriorityQueue {
	constructor(compare, values) {
		Object.defineProperty(this, '__pq', { value: true });
		Object.defineProperty(this, '_cmp', { value: typeof compare === 'function' ? compare : (a, b) => (a < b ? -1 : a > b ? 1 : 0), writable: true });
		Object.defineProperty(this, '_h', { value: [] });
		if (Array.isArray(values)) for (const v of values) this.enqueue(v);
	}
	size() { return this._h.length; }
	isEmpty() { return this._h.length === 0; }
	front() { return this._h.length ? this._h[0] : null; }
	enqueue(x) {
		const h = this._h; h.push(x);
		let i = h.length - 1;
		while (i > 0) { const p = (i - 1) >> 1; if (this._cmp(h[i], h[p]) >= 0) break; [h[i], h[p]] = [h[p], h[i]]; i = p; }
		return this;
	}
	push(x) { return this.enqueue(x); }
	dequeue() {
		const h = this._h; if (!h.length) return null;
		const top = h[0]; const last = h.pop();
		if (h.length) {
			h[0] = last; let i = 0;
			for (;;) {
				const l = 2 * i + 1, r = l + 1; let m = i;
				if (l < h.length && this._cmp(h[l], h[m]) < 0) m = l;
				if (r < h.length && this._cmp(h[r], h[m]) < 0) m = r;
				if (m === i) break; [h[i], h[m]] = [h[m], h[i]]; i = m;
			}
		}
		return top;
	}
	pop() { return this.dequeue(); }
	toArray() { return [...this._h].sort(this._cmp); }
	clear() { this._h.length = 0; }
	[Symbol.iterator]() { return this.toArray()[Symbol.iterator](); }
}
const __pick = (g) => (typeof g === 'function' ? g : g && typeof g.priority === 'function' ? g.priority : (x) => x);
class MinPriorityQueue extends PriorityQueue {
	constructor(getter, values) { const g = __pick(getter); super((a, b) => { const x = g(a), y = g(b); return x < y ? -1 : x > y ? 1 : 0; }, values); }
}
class MaxPriorityQueue extends PriorityQueue {
	constructor(getter, values) { const g = __pick(getter); super((a, b) => { const x = g(a), y = g(b); return x > y ? -1 : x < y ? 1 : 0; }, values); }
}
class Queue {
	constructor(items) { Object.defineProperty(this, '__queue', { value: true }); Object.defineProperty(this, '_q', { value: Array.isArray(items) ? [...items] : [] }); }
	enqueue(x) { this._q.push(x); return this; }
	push(x) { return this.enqueue(x); }
	dequeue() { return this._q.length ? this._q.shift() : null; }
	pop() { return this.dequeue(); }
	front() { return this._q.length ? this._q[0] : null; }
	back() { return this._q.length ? this._q[this._q.length - 1] : null; }
	size() { return this._q.length; }
	isEmpty() { return this._q.length === 0; }
	toArray() { return [...this._q]; }
	clear() { this._q.length = 0; }
}
`;

const STOP = Symbol('step limit');
const TDZ = Symbol('not yet declared');

const tag = (o) => Object.prototype.toString.call(o);
const isPlain = (o) => {
	const p = Object.getPrototypeOf(o);
	return p === null || Object.getPrototypeOf(p) === null;
};
const intKey = (k) => (/^-?(0|[1-9]\d{0,15})$/.test(k) ? Number(k) : k);

function makeRuntime(maxSteps, maxItems, format) {
	const steps = [];
	const frames = [];
	const ids = new Map();
	let out = '';
	let stopped = false;

	const oid = (o) => {
		if (!ids.has(o)) ids.set(o, `o${ids.size}`);
		return ids.get(o);
	};

	function encList(arr, heap, type, owner = arr) {
		const k = oid(owner);
		if (heap[k]) return { ref: k };
		const node = (heap[k] = { type });
		node.items = Array.from(arr.slice(0, maxItems), (x) => enc(x, heap) ?? { v: null });
		node.size = arr.length;
		return { ref: k };
	}

	function enc(v, heap) {
		if (v === null || v === undefined) return { v: null };
		const t = typeof v;
		if (t === 'boolean' || t === 'string') return { v };
		if (t === 'number') {
			if (Number.isInteger(v) && Number.isSafeInteger(v)) return { v };
			if (Number.isNaN(v)) return { v: 'nan' };
			if (!Number.isFinite(v)) return { v: v > 0 ? 'inf' : '-inf' };
			return { v: String(v) }; // like Python's float repr: the page turns it back into a number
		}
		if (t === 'bigint') return { v: String(v) };
		if (t !== 'object') return null; // functions, symbols
		if (v.__pq) return encList(v._h, heap, 'list');
		if (v.__queue) return encList(v._q, heap, 'deque');
		const k = oid(v);
		if (heap[k]) return { ref: k };
		if (Array.isArray(v)) return encList(v, heap, 'list');
		if (ArrayBuffer.isView(v) && !(tag(v) === '[object DataView]')) return encList(Array.from(v), heap, 'list', v);
		const node = (heap[k] = { type: 'object' });
		const T = tag(v);
		if (T === '[object Map]') {
			node.type = 'dict';
			const all = [...v.entries()];
			node.entries = all.slice(0, maxItems).map(([a, b]) => [enc(a, heap) ?? { v: null }, enc(b, heap) ?? { v: null }]);
			node.size = all.length;
		} else if (T === '[object Set]') {
			node.type = 'set';
			const all = [...v];
			node.items = all.slice(0, maxItems).map((x) => enc(x, heap) ?? { v: null });
			node.size = all.length;
		} else if (isPlain(v)) {
			// an object used as a hash map
			node.type = 'dict';
			const keys = Object.keys(v);
			node.entries = keys.slice(0, maxItems).map((key) => [{ v: intKey(key) }, enc(v[key], heap) ?? { v: null }]);
			node.size = keys.length;
		} else if (T === '[object Object]') {
			node.type = v.constructor?.name || 'object';
			node.fields = {};
			for (const [a, b] of Object.entries(v)) {
				const e = enc(b, heap);
				if (e) node.fields[a] = e;
			}
		} else {
			node.type = T.slice(8, -1);
			node.repr = String(v);
		}
		return { ref: k };
	}

	function snap(event, frame, next, extra) {
		if (steps.length >= maxSteps) {
			stopped = true;
			throw STOP;
		}
		const heap = {};
		const stack = frames.map((f) => {
			const vars = {};
			const raw = f.get ? f.get() : {};
			for (const [name, val] of Object.entries(raw)) {
				if (val === TDZ) continue;
				const e = enc(val, heap);
				if (e) vars[name] = e;
			}
			return { fn: f.fn, vars };
		});
		const step = { event, ran: frame.last ?? null, next, stack, heap, stdout: out };
		if (event === 'return') step.value = enc(extra, heap) ?? { v: null };
		if (event === 'exception') step.error = extra;
		steps.push(step);
	}

	const errText = (e) => (e && typeof e === 'object' && 'message' in e ? `${e.name || 'Error'}: ${e.message}` : `Error: ${String(e)}`);

	const globals = {
		__v(f) {
			try {
				return f();
			} catch {
				return TDZ;
			}
		},
		__enter(fn) {
			const f = { fn, get: null, last: null, ret: undefined };
			frames.push(f);
			return f;
		},
		__t(line, get) {
			if (stopped) throw STOP;
			const f = frames[frames.length - 1];
			f.get = get;
			snap('line', f, line);
			f.last = line;
		},
		__ret(f, v) {
			f.ret = v;
			return v;
		},
		__exc(f, e) {
			if (e === STOP || stopped) return;
			f.errored = true;
			snap('exception', f, null, errText(e));
		},
		__leave(f) {
			try {
				// a frame that never ran a line (a file of declarations) adds nothing to watch
				if (!stopped && f.last !== null) snap('return', f, null, f.errored ? undefined : f.ret);
			} finally {
				const i = frames.lastIndexOf(f);
				if (i >= 0) frames.splice(i);
			}
		},
		*__iter(line, get, it) {
			const f = frames[frames.length - 1];
			for (const v of it) {
				if (stopped) throw STOP;
				f.get = get;
				snap('line', f, line);
				f.last = line;
				yield v;
			}
			if (stopped) throw STOP;
			f.get = get;
			snap('line', f, line);
			f.last = line;
		},
		__keys: (o) => (o == null ? [] : Object.keys(o)),
		__exports: {},
		console: {
			log: (...a) => void (out += format(...a) + '\n'),
			info: (...a) => void (out += format(...a) + '\n'),
			debug: (...a) => void (out += format(...a) + '\n'),
			warn: (...a) => void (out += format(...a) + '\n'),
			error: (...a) => void (out += format(...a) + '\n'),
			table: (...a) => void (out += format(...a) + '\n')
		}
	};

	return {
		globals,
		steps,
		print: (s) => void (out += s + '\n'),
		get stdout() {
			return out;
		},
		errText,
		isStop: (e) => e === STOP
	};
}

// ------------------------------------------------------------------ LeetCode input and output

function buildList(ctx, vals) {
	if (vals == null) return null;
	const dummy = new ctx.ListNode(0);
	let cur = dummy;
	for (const v of vals) {
		cur.next = new ctx.ListNode(v);
		cur = cur.next;
	}
	return dummy.next;
}

function buildTree(ctx, vals) {
	if (!Array.isArray(vals) || !vals.length || vals[0] === null) return null;
	const root = new ctx.TreeNode(vals[0]);
	const q = [root];
	let i = 1, qi = 0;
	while (qi < q.length && i < vals.length) {
		const n = q[qi++];
		if (i < vals.length && vals[i] !== null) q.push((n.left = new ctx.TreeNode(vals[i])));
		i++;
		if (i < vals.length && vals[i] !== null) q.push((n.right = new ctx.TreeNode(vals[i])));
		i++;
	}
	return root;
}

const isArrayType = (ann) => /\[\]\s*$|^Array</.test(ann.replace(/\s/g, ''));

function convert(ctx, value, ann = '') {
	if (/TreeNode/.test(ann)) {
		if (isArrayType(ann) && Array.isArray(value) && value.length && Array.isArray(value[0])) return value.map((v) => buildTree(ctx, v));
		return buildTree(ctx, value);
	}
	if (/ListNode/.test(ann)) {
		if (isArrayType(ann) && Array.isArray(value) && (!value.length || Array.isArray(value[0]) || value[0] === null)) return value.map((v) => buildList(ctx, v));
		return buildList(ctx, value);
	}
	return value;
}

function serialize(v, depth = 0) {
	if (v === undefined) return null;
	if (v === null || typeof v !== 'object') return typeof v === 'number' && !Number.isFinite(v) ? String(v) : v;
	const name = v.constructor?.name;
	if (name === 'ListNode') {
		const out = [], seen = new Set();
		while (v && !seen.has(v) && out.length < 1000) {
			seen.add(v);
			out.push(v.val);
			v = v.next;
		}
		return out;
	}
	if (name === 'TreeNode') {
		const out = [], q = [v];
		let qi = 0;
		while (qi < q.length && out.length < 2000) {
			const n = q[qi++];
			if (!n) {
				out.push(null);
				continue;
			}
			out.push(n.val);
			q.push(n.left, n.right);
		}
		while (out.length && out.at(-1) === null) out.pop();
		return out;
	}
	if (depth > 20) return null;
	if (v.__pq) return v.toArray().map((x) => serialize(x, depth + 1));
	if (v.__queue) return v.toArray().map((x) => serialize(x, depth + 1));
	if (Array.isArray(v) || ArrayBuffer.isView(v)) return Array.from(v, (x) => serialize(x, depth + 1));
	const T = tag(v);
	if (T === '[object Set]') return [...v].map((x) => serialize(x, depth + 1));
	if (T === '[object Map]') return Object.fromEntries([...v].map(([a, b]) => [String(a), serialize(b, depth + 1)]));
	return Object.fromEntries(Object.entries(v).map(([a, b]) => [a, serialize(b, depth + 1)]));
}

const toText = (v) => {
	try {
		return JSON.stringify(serialize(v)) ?? 'null';
	} catch {
		return String(v);
	}
};

function parseInput(text) {
	const t = (text ?? '').trim();
	if (!t) throw new Error('empty input');
	return JSON.parse(t);
}

// ------------------------------------------------------------------ the driver

/** Same result shape as vestigium.py's run(): a trace, or { syntaxError } / { inputError }. */
export function run(source, info, inputs = {}, maxSteps = 2000, maxItems = 200) {
	const bad = syntaxError(source);
	if (bad) return { syntaxError: bad };
	info = info && info.mode ? info : detect(source);
	const mode = info.mode;
	const entry = mode === 'design' ? info.className : mode === 'solution' ? (info.className ?? info.method) : null;

	const format = (...a) => formatWithOptions({ colors: false, depth: 4, breakLength: Infinity }, ...a);
	const rt = makeRuntime(maxSteps, maxItems, format);
	const ctx = vm.createContext({});
	vm.runInContext(PRELUDE + '\n;globalThis.ListNode = ListNode; globalThis.TreeNode = TreeNode; globalThis.PriorityQueue = PriorityQueue; globalThis.MinPriorityQueue = MinPriorityQueue; globalThis.MaxPriorityQueue = MaxPriorityQueue; globalThis.Queue = Queue;', ctx);
	Object.assign(ctx, rt.globals);

	let call = null;
	if (mode === 'solution') {
		const args = [];
		for (const p of info.params ?? []) {
			let val;
			try {
				val = parseInput(inputs[p.name]);
			} catch (e) {
				return { inputError: { param: p.name, msg: `could not read ${p.name}: ${e.message}` } };
			}
			args.push(convert(ctx, val, p.annotation));
		}
		call = (target) => {
			const fn = info.className ? (...a) => new target()[info.method](...a) : target;
			if (typeof fn !== 'function') throw new Error(`${info.method} is not a function`);
			const res = fn(...args);
			rt.print(toText(res === undefined && args.length ? args[0] : res));
		};
	} else if (mode === 'design') {
		let ops, argl;
		try {
			ops = parseInput(inputs.operations);
			argl = parseInput(inputs.arguments);
		} catch (e) {
			return { inputError: { param: 'operations', msg: `could not read the operations: ${e.message}` } };
		}
		if (!Array.isArray(ops) || !Array.isArray(argl) || ops.length !== argl.length) {
			return { inputError: { param: 'operations', msg: 'operations and arguments must be two lists of the same length' } };
		}
		call = (Cls) => {
			const out = [];
			let inst = null;
			ops.forEach((op, i) => {
				const a = argl[i] ?? [];
				if (inst === null) {
					inst = new Cls(...a);
					out.push(null);
				} else {
					const r = inst[op](...a);
					out.push(r === undefined ? null : r);
				}
			});
			rt.print(toText(out));
		};
	}

	let error = null;
	try {
		const js = instrument(source, entry);
		vm.runInContext(js, ctx, { filename: 'solution.js' });
		if (call) call(ctx.__exports.entry);
	} catch (e) {
		error = rt.isStop(e) ? 'step_limit' : rt.errText(e);
	}
	return { steps: rt.steps, error, stdout: rt.stdout, analysis: analyze(source), info };
}

export { detect };
