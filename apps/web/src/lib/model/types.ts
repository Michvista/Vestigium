// The shapes produced by static/py/tracer.py and static/py/vestigium.py.

export type Scalar = null | boolean | number | string;
/** A value: a plain scalar, or a reference into the step's heap. Floats arrive as repr strings. */
export type Val = { v: Scalar } | { ref: string };

export interface HeapNode {
	type: string;
	items?: Val[];
	entries?: [Val, Val][];
	fields?: Record<string, Val>;
	size?: number;
	repr?: string;
}

export interface Frame {
	fn: string;
	vars: Record<string, Val>;
}

export interface Step {
	event: 'line' | 'return' | 'exception';
	/** The line that just finished. The picture belongs to this line. */
	ran: number | null;
	/** The line about to run. */
	next: number | null;
	stack: Frame[];
	heap: Record<string, HeapNode>;
	stdout: string;
	value?: Val | null;
	error?: string;
}

/** Restricted expression: names, numbers, + - * //, nested indexing, field reads. */
export type RExpr =
	| { n: string }
	| { c: number | string }
	| { op: 'neg'; a: RExpr }
	| { op: '+' | '-' | '*' | '//'; a: RExpr; b: RExpr }
	| { sub: RExpr; i: RExpr }
	| { attr: RExpr; f: string }
	| { tup: RExpr[] };

export interface LineInfo {
	subs: { c: RExpr; i: RExpr; store: boolean }[];
	lookups: { c: RExpr; k: RExpr; how: 'in' | 'get' | 'index' }[];
	dp: string[];
	calls: string[];
}

export interface CondInfo {
	text: string;
	kind: 'if' | 'elif' | 'while';
	body: [number, number];
	orelse: number | null;
}

export interface Analysis {
	indexVars: Record<string, string[]>;
	gridVars: Record<string, [string, string][]>;
	methods: Record<string, string[]>;
	heaps: string[];
	sortLike: string[];
	dpLike: string[];
	builtFrom: Record<string, string[]>;
	mids: { mid: string; lo: string; hi: string }[];
	bitOps: boolean;
	conds: Record<string, CondInfo>;
	loops: number[];
	funcs: string[];
	recursive: string[];
	/** Parameter names of every function, so a call shows its arguments and not its closure. */
	params: Record<string, string[]>;
	lines: Record<string, LineInfo>;
	lineCount: number;
	names: string[];
}

export type RunMode = 'script' | 'solution' | 'design';

export interface CodeInfo {
	mode: RunMode;
	className?: string;
	method?: string;
	params: { name: string; annotation: string }[];
	methods?: string[];
	ctor?: string[];
}

export interface Trace {
	steps: Step[];
	error: string | null;
	stdout: string;
	analysis: Analysis;
	info: CodeInfo;
}

export type RunOutcome =
	| { kind: 'trace'; trace: Trace }
	| { kind: 'syntax'; line: number; col: number; msg: string }
	| { kind: 'input'; param: string; msg: string }
	| { kind: 'timeout' }
	| { kind: 'crash'; msg: string };
