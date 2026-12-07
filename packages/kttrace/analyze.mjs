// Reads Kotlin source for the parts the pictures need: how to run it (detect) and the same static
// analysis the Python side writes with `ast` (analyze). A small, forgiving parser: it never runs
// code, and anything it doesn't understand just adds nothing to the analysis.

// ------------------------------------------------------------------ tokens

const OPS = ['..<', '===', '!==', '?.', '?:', '!!', '..', '->', '::', '==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '++', '--'];
const KEYWORDS = new Set(['package', 'import', 'class', 'interface', 'object', 'fun', 'val', 'var', 'if', 'else', 'when', 'for', 'while', 'do', 'return', 'break', 'continue', 'throw', 'try', 'catch', 'finally', 'in', 'is', 'as', 'this', 'super', 'null', 'true', 'false', 'typealias', 'init', 'constructor', 'companion']);
const MODIFIERS = new Set(['public', 'private', 'protected', 'internal', 'open', 'abstract', 'final', 'override', 'data', 'inner', 'sealed', 'enum', 'inline', 'tailrec', 'operator', 'infix', 'lateinit', 'const', 'suspend', 'external', 'annotation', 'value', 'noinline', 'crossinline', 'vararg', 'reified', 'expect', 'actual']);

export function lex(src) {
	const out = [];
	let i = 0, line = 1;
	const push = (t, v, s, l = line) => out.push({ t, v, s, e: i, line: l });
	while (i < src.length) {
		const c = src[i];
		if (c === '\n') {
			i++;
			push('nl', '\n', i - 1);
			line++;
			continue;
		}
		if (c === ' ' || c === '\t' || c === '\r' || c === '\f') {
			i++;
			continue;
		}
		if (src.startsWith('//', i)) {
			while (i < src.length && src[i] !== '\n') i++;
			continue;
		}
		if (src.startsWith('/*', i)) {
			let depth = 0;
			do {
				if (src.startsWith('/*', i)) {
					depth++;
					i += 2;
				} else if (src.startsWith('*/', i)) {
					depth--;
					i += 2;
				} else {
					if (src[i] === '\n') line++;
					i++;
				}
			} while (depth > 0 && i < src.length);
			continue;
		}
		const s = i, l = line;
		if (src.startsWith('"""', i)) {
			i += 3;
			while (i < src.length && !src.startsWith('"""', i)) {
				if (src[i] === '\n') line++;
				i++;
			}
			i = Math.min(src.length, i + 3);
			while (src[i] === '"') i++;
			push('str', src.slice(s + 3, i - 3), s, l);
			continue;
		}
		if (c === '"') {
			i++;
			let depth = 0;
			while (i < src.length) {
				const d = src[i];
				if (d === '\\') {
					i += 2;
					continue;
				}
				if (d === '$' && src[i + 1] === '{') {
					depth++;
					i += 2;
					continue;
				}
				if (depth > 0 && d === '}') {
					depth--;
					i++;
					continue;
				}
				if (depth === 0 && (d === '"' || d === '\n')) break;
				i++;
			}
			if (src[i] === '"') i++;
			push('str', src.slice(s + 1, i - 1), s, l);
			continue;
		}
		if (c === "'") {
			i++;
			while (i < src.length && src[i] !== "'" && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1;
			if (src[i] === "'") i++;
			push('chr', src.slice(s + 1, i - 1), s, l);
			continue;
		}
		if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? '') && src[i - 1] !== '.')) {
			if (/^0[xXbB]/.test(src.slice(i, i + 2))) {
				i += 2;
				while (/[0-9a-fA-F_]/.test(src[i] ?? '')) i++;
			} else {
				while (/[0-9_]/.test(src[i] ?? '')) i++;
				if (src[i] === '.' && /[0-9]/.test(src[i + 1] ?? '')) {
					i++;
					while (/[0-9_]/.test(src[i] ?? '')) i++;
				}
				if (/[eE]/.test(src[i] ?? '') && /[0-9+-]/.test(src[i + 1] ?? '')) {
					i += 2;
					while (/[0-9_]/.test(src[i] ?? '')) i++;
				}
			}
			while (/[lLuUfF]/.test(src[i] ?? '')) i++;
			push('num', src.slice(s, i).replace(/_/g, ''), s, l);
			continue;
		}
		if (c === '`') {
			i++;
			while (i < src.length && src[i] !== '`' && src[i] !== '\n') i++;
			i++;
			push('id', src.slice(s + 1, i - 1), s, l);
			continue;
		}
		if (/[\p{L}_]/u.test(c)) {
			while (i < src.length && /[\p{L}\p{N}_]/u.test(src[i])) i++;
			push('id', src.slice(s, i), s, l);
			continue;
		}
		if (c === '@') {
			// an annotation (@JvmStatic, @Suppress("x")) or a label (loop@, return@forEach): skip the name
			i++;
			while (i < src.length && /[\p{L}\p{N}_.]/u.test(src[i])) i++;
			continue;
		}
		const op = OPS.find((o) => src.startsWith(o, i));
		i += op ? op.length : 1;
		push('op', op ?? c, s, l);
	}
	out.push({ t: 'eof', v: '', s: src.length, e: src.length, line });
	return out;
}

// ------------------------------------------------------------------ parser

class Parser {
	constructor(src) {
		this.src = src;
		this.toks = lex(src);
		this.i = 0;
		this.errors = [];
	}
	get tok() {
		return this.toks[this.i];
	}
	at(v, k = 0) {
		const t = this.toks[this.i + k];
		return t && (t.t === 'op' || t.t === 'id') && t.v === v;
	}
	next() {
		return this.toks[this.i++] ?? this.toks.at(-1);
	}
	/** The next token that isn't a newline. */
	peekSig() {
		let j = this.i;
		while (this.toks[j].t === 'nl') j++;
		return this.toks[j];
	}
	nl() {
		while (this.tok.t === 'nl' || this.at(';')) this.i++;
	}
	eat(v) {
		if (this.at(v)) return this.next();
		return null;
	}
	expect(v) {
		const t = this.eat(v);
		if (!t) {
			this.errors.push({ line: this.tok.line, msg: `expected ${v}` });
			// skip ahead one token so a bad file can't loop
			if (this.tok.t !== 'eof') this.i++;
		}
		return t;
	}
	node(k, start, props) {
		const last = this.toks[Math.max(0, this.i - 1)];
		return { k, line: start.line, endLine: Math.max(start.line, last.line), s: start.s, e: Math.max(start.s, last.e), ...props };
	}
	skipModifiers() {
		for (;;) {
			const t = this.tok;
			if (t.t === 'id' && MODIFIERS.has(t.v) && this.toks[this.i + 1].t === 'id') this.i++;
			else if (t.t === 'id' && t.v === 'companion' && this.at('object', 1)) this.i++;
			else return;
		}
	}
	skipBalanced(open, close) {
		let depth = 0;
		do {
			if (this.at(open)) depth++;
			else if (this.at(close)) depth--;
			if (this.tok.t === 'eof') return;
			this.i++;
		} while (depth > 0);
	}
	/** Skips a type: Int, List<IntArray>?, (Int, Int) -> Boolean, Map.Entry<K, V>. */
	type() {
		const start = this.i;
		if (this.at('suspend')) this.i++;
		if (this.at('(')) {
			this.skipBalanced('(', ')');
			if (this.eat('->')) this.type();
		} else {
			if (this.tok.t !== 'id' && !this.at('*')) return '';
			this.i++;
			while (this.at('.') && this.toks[this.i + 1].t === 'id') this.i += 2;
			if (this.at('<')) this.typeArgs();
		}
		while (this.at('?')) this.i++;
		if (this.at('.') && this.toks[this.i + 1].t === 'id' && this.at('(', 2) === false && start === this.i - 1) return this.text(start);
		return this.text(start);
	}
	text(startIndex) {
		const a = this.toks[startIndex], b = this.toks[this.i - 1];
		return a && b && b.e >= a.s ? this.src.slice(a.s, b.e) : '';
	}
	typeArgs() {
		this.expect('<');
		for (;;) {
			while (this.tok.t === 'nl') this.i++;
			if (this.at('in') || this.at('out')) this.i++;
			if (this.at('*')) this.i++;
			else this.type();
			while (this.tok.t === 'nl') this.i++;
			if (this.eat(',')) continue;
			this.expect('>');
			return;
		}
	}
	/** Is this `<` the start of type arguments (listOf<Int>(), HashMap<Int, Int>())? */
	looksLikeTypeArgs() {
		let j = this.i, depth = 0;
		for (; j < this.toks.length; j++) {
			const t = this.toks[j];
			if (t.t === 'op' && t.v === '<') depth++;
			else if (t.t === 'op' && t.v === '>') {
				depth--;
				if (depth === 0) break;
			} else if (t.t === 'id' || (t.t === 'op' && [',', '.', '?', '*', '(', ')', '->'].includes(t.v))) continue;
			else return false;
		}
		const after = this.toks[j + 1];
		return depth === 0 && !!after && after.t === 'op' && ['(', '{', '::', '.'].includes(after.v);
	}

	// ---------------------------------------------------------------- declarations

	file() {
		const decls = [];
		let pkg = null;
		this.nl();
		while (this.tok.t !== 'eof') {
			if (this.at('package')) {
				this.i++;
				const s = this.i;
				while (this.tok.t !== 'nl' && this.tok.t !== 'eof' && !this.at(';')) this.i++;
				pkg = this.text(s).replace(/\s/g, '');
			} else if (this.at('import') || this.at('typealias')) {
				while (this.tok.t !== 'nl' && this.tok.t !== 'eof' && !this.at(';')) this.i++;
			} else {
				const before = this.i;
				const d = this.declaration(true);
				if (d) decls.push(d);
				if (this.i === before) this.i++;
			}
			this.nl();
		}
		return { k: 'file', decls, pkg, line: 1, endLine: this.tok.line, s: 0, e: this.src.length };
	}

	declaration(top) {
		this.skipModifiers();
		const start = this.tok;
		if (this.at('class') || this.at('interface') || this.at('object') || (this.at('enum') && this.at('class', 1))) return this.classDecl();
		if (this.at('fun')) return this.funDecl();
		if (this.at('val') || this.at('var')) return this.varDecl();
		if (this.at('init')) {
			this.i++;
			return this.node('init', start, { body: this.block() });
		}
		if (this.at('constructor')) {
			this.i++;
			const params = this.params();
			if (this.eat(':')) this.expr();
			const body = this.at('{') ? this.block() : null;
			return this.node('fun', start, { name: 'constructor', params, body, ctor: true });
		}
		if (top) {
			// top-level statements are not Kotlin, but keep going
			const s = this.statement();
			return s;
		}
		return null;
	}

	classDecl() {
		const start = this.tok;
		if (this.at('enum')) this.i++;
		const kind = this.next().v;
		let name = null;
		if (this.tok.t === 'id' && !this.at(':')) name = this.next().v;
		if (this.at('<')) this.typeArgs();
		let ctor = [];
		this.skipModifiers();
		if (this.at('constructor')) this.i++;
		if (this.at('(')) ctor = this.params(true);
		if (this.eat(':')) {
			do {
				this.nl();
				this.type();
				if (this.at('(')) this.skipBalanced('(', ')');
				if (this.at('by')) {
					this.i++;
					this.expr();
				}
			} while (this.eat(','));
		}
		const members = [];
		if (this.at('{')) {
			this.i++;
			this.nl();
			// enum entries: A, B(1), C { ... };
			if (kind === 'class' && this.toks.slice(0, this.i).some((t) => t.v === 'enum' && t.line === start.line)) {
				while (!this.at(';') && !this.at('}') && this.tok.t !== 'eof') this.i++;
				this.eat(';');
			}
			while (!this.at('}') && this.tok.t !== 'eof') {
				const before = this.i;
				const d = this.declaration(false);
				if (d) members.push(d);
				if (this.i === before) this.i++;
				this.nl();
			}
			this.expect('}');
		}
		return this.node('class', start, { kind, name, ctor, members });
	}

	/** (a: Int, val b: List<Int> = listOf()) */
	params(ctor = false) {
		const out = [];
		this.expect('(');
		for (;;) {
			this.nl();
			if (this.eat(')')) break;
			this.skipModifiers();
			let prop = false;
			if (this.at('val') || this.at('var')) {
				prop = ctor;
				this.i++;
			}
			const t = this.tok;
			const name = this.tok.t === 'id' ? this.next().v : '_';
			let annotation = '';
			if (this.eat(':')) annotation = this.type();
			if (this.eat('=')) this.expr();
			out.push({ name, annotation, prop, line: t.line });
			this.nl();
			if (this.eat(',')) continue;
			this.expect(')');
			break;
		}
		return out;
	}

	funDecl() {
		const start = this.next(); // fun
		if (this.at('<')) this.typeArgs();
		// extension receiver: fun IntArray.swap(i: Int, j: Int)
		let name = null;
		const s = this.i;
		while (this.tok.t === 'id' || this.at('.') || this.at('<') || this.at('?')) {
			if (this.at('<')) this.typeArgs();
			else this.i++;
			if (this.at('(')) break;
		}
		const words = this.toks.slice(s, this.i).filter((t) => t.t === 'id');
		name = words.length ? words.at(-1).v : '<anonymous>';
		const params = this.at('(') ? this.params() : [];
		let ret = '';
		if (this.eat(':')) ret = this.type();
		if (this.at('where')) while (!this.at('{') && !this.at('=') && this.tok.t !== 'nl' && this.tok.t !== 'eof') this.i++;
		let body = null, expr = null;
		if (this.at('{')) body = this.block();
		else if (this.eat('=')) {
			this.nl();
			expr = this.expr();
		}
		return this.node('fun', start, { name, params, ret, body, expr });
	}

	varDecl() {
		const start = this.next(); // val | var
		if (this.at('<')) this.typeArgs();
		const names = [];
		if (this.at('(')) {
			this.i++;
			for (;;) {
				this.nl();
				if (this.tok.t === 'id') names.push(this.next().v);
				if (this.eat(':')) this.type();
				this.nl();
				if (this.eat(',')) continue;
				this.expect(')');
				break;
			}
		} else {
			// extension property receivers are rare; take the last name before : or =
			while (this.tok.t === 'id' && this.at('.', 1)) this.i += 2;
			if (this.tok.t === 'id') names.push(this.next().v);
		}
		if (this.eat(':')) this.type();
		let init = null;
		if (this.eat('=') || this.eat('by')) {
			this.nl();
			init = this.expr();
		}
		// custom get()/set(v) on the next lines
		for (;;) {
			const save = this.i;
			this.nl();
			this.skipModifiers();
			if ((this.at('get') || this.at('set')) && this.at('(', 1)) {
				this.i++;
				this.skipBalanced('(', ')');
				if (this.eat(':')) this.type();
				if (this.at('{')) this.block();
				else if (this.eat('=')) this.expr();
				continue;
			}
			this.i = save;
			break;
		}
		return this.node('var', start, { names, init });
	}

	// ---------------------------------------------------------------- statements

	block() {
		const start = this.tok;
		this.expect('{');
		const body = this.statements();
		this.expect('}');
		return this.node('block', start, { body });
	}
	statements() {
		const body = [];
		this.nl();
		while (!this.at('}') && this.tok.t !== 'eof') {
			const before = this.i;
			const s = this.statement();
			if (s) body.push(s);
			if (this.i === before) this.i++;
			this.nl();
		}
		return body;
	}
	/** The body of if/for/while: a block or one statement. */
	controlBody() {
		this.nl();
		if (this.at('{')) return this.block();
		const start = this.tok;
		const s = this.statement();
		return s ?? this.node('block', start, { body: [] });
	}

	statement() {
		this.skipModifiers();
		const start = this.tok;
		if (this.at('val') || this.at('var')) return this.varDecl();
		if (this.at('fun') && this.toks[this.i + 1].t === 'id') return this.funDecl();
		if (this.at('class') || this.at('interface') || (this.at('object') && this.toks[this.i + 1].t === 'id') || (this.at('data') && this.at('class', 1))) {
			this.skipModifiers();
			return this.classDecl();
		}
		if (this.at('for')) {
			this.i++;
			this.expect('(');
			const vars = [];
			if (this.at('val') || this.at('var')) this.i++;
			if (this.at('(')) {
				this.i++;
				while (!this.at(')') && this.tok.t !== 'eof') {
					if (this.tok.t === 'id') vars.push(this.tok.v);
					this.i++;
					if (this.at(':')) {
						this.i++;
						this.type();
					}
				}
				this.expect(')');
			} else if (this.tok.t === 'id') vars.push(this.next().v);
			if (this.eat(':')) this.type();
			this.expect('in');
			const iter = this.expr();
			this.expect(')');
			const body = this.controlBody();
			return this.node('for', start, { vars, iter, body });
		}
		if (this.at('while')) {
			this.i++;
			this.expect('(');
			const cond = this.expr();
			this.expect(')');
			const body = this.at(';') ? this.node('block', start, { body: [] }) : this.controlBody();
			return this.node('while', start, { cond, body });
		}
		if (this.at('do')) {
			this.i++;
			const body = this.controlBody();
			this.nl();
			this.expect('while');
			this.expect('(');
			const cond = this.expr();
			this.expect(')');
			return this.node('do', start, { cond, body });
		}
		const e = this.expr();
		if (!e) return null;
		const op = this.tok;
		if (op.t === 'op' && ['=', '+=', '-=', '*=', '/=', '%='].includes(op.v)) {
			this.i++;
			this.nl();
			const value = this.expr();
			return this.node('assign', start, { op: op.v, target: e, value });
		}
		return e;
	}

	// ---------------------------------------------------------------- expressions

	expr() {
		return this.binary(0);
	}

	static LEVELS = [
		['||'],
		['&&'],
		['==', '!=', '===', '!=='],
		['<', '>', '<=', '>='],
		['in', '!in', 'is', '!is'],
		['?:'],
		['infix'],
		['..', '..<'],
		['+', '-'],
		['*', '/', '%'],
		['as', 'as?']
	];

	/** The operator at the cursor for this level, or null. Newlines continue only before . ?: && || */
	opAt(level) {
		let j = this.i;
		const cont = ['?:', '&&', '||'];
		if (this.toks[j].t === 'nl') {
			while (this.toks[j].t === 'nl') j++;
			if (!(this.toks[j].t === 'op' && cont.includes(this.toks[j].v))) return null;
		}
		const t = this.toks[j];
		const ops = Parser.LEVELS[level];
		if (ops[0] === 'infix') {
			if (t.t === 'id' && !KEYWORDS.has(t.v) && !MODIFIERS.has(t.v) && t.line === this.toks[j - 1].line) {
				const n = this.toks[j + 1];
				// `a until b` but not `val x` on the next statement
				if (n && n.t !== 'nl' && !(n.t === 'op' && ['=', ')', ',', '}', ':', '.'].includes(n.v))) return { j, v: t.v, len: 1 };
			}
			return null;
		}
		if (t.t === 'op' && t.v === '!' && (this.toks[j + 1].v === 'in' || this.toks[j + 1].v === 'is') && this.toks[j + 1].s === t.e) {
			const v = '!' + this.toks[j + 1].v;
			return ops.includes(v) ? { j, v, len: 2 } : null;
		}
		if (t.v === 'as' && this.toks[j + 1].v === '?' && ops.includes('as?')) return { j, v: 'as?', len: 2 };
		if ((t.t === 'op' || (t.t === 'id' && (t.v === 'in' || t.v === 'is' || t.v === 'as'))) && ops.includes(t.v)) {
			return { j, v: t.v, len: 1 };
		}
		return null;
	}

	binary(level) {
		if (level >= Parser.LEVELS.length) return this.prefix();
		const start = this.tok;
		let left = this.binary(level + 1);
		if (!left) return null;
		for (;;) {
			const op = this.opAt(level);
			if (!op) return left;
			this.i = op.j + op.len;
			this.nl();
			let right;
			if (op.v === 'is' || op.v === '!is' || op.v === 'as' || op.v === 'as?') {
				const s = this.tok;
				const type = this.type();
				right = this.node('type', s, { type });
				if (op.v === 'as' || op.v === 'as?') {
					left = this.node('paren', start, { a: left });
					continue;
				}
			} else right = this.binary(level + 1);
			if (!right) return left;
			left = this.node('bin', start, { op: op.v, a: left, b: right });
		}
	}

	prefix() {
		const start = this.tok;
		if (this.tok.t === 'op' && ['-', '+', '!', '++', '--'].includes(this.tok.v)) {
			const op = this.next().v;
			const a = this.prefix();
			return a ? this.node('un', start, { op, a }) : null;
		}
		return this.postfix();
	}

	postfix() {
		const start = this.tok;
		let e = this.primary();
		if (!e) return null;
		for (;;) {
			const t = this.tok;
			const sig = this.peekSig();
			if (sig.t === 'op' && (sig.v === '.' || sig.v === '?.') && !(this.toks[this.toks.indexOf(sig) + 1]?.t === 'op' && this.toks[this.toks.indexOf(sig) + 1]?.v === '.')) {
				while (this.tok.t === 'nl') this.i++;
				const safe = this.next().v === '?.';
				this.nl();
				const nameTok = this.tok;
				if (nameTok.t !== 'id') return e;
				this.i++;
				e = this.node('member', start, { obj: e, name: nameTok.v, safe });
				if (this.at('<') && this.looksLikeTypeArgs()) this.typeArgs();
				continue;
			}
			if (t.t === 'op' && t.v === '::') {
				this.i++;
				if (this.tok.t === 'id') this.i++;
				e = this.node('ref', start, { a: e });
				continue;
			}
			if (t.t === 'op' && t.v === '(') {
				const args = this.args('(', ')');
				let lambda = null;
				if (this.at('{')) lambda = this.lambda();
				e = this.node('call', start, { fn: e, args, lambda });
				continue;
			}
			if (t.t === 'op' && t.v === '{' && (e.k === 'name' || e.k === 'member' || e.k === 'call')) {
				const lambda = this.lambda();
				e = this.node('call', start, { fn: e.k === 'call' ? e.fn : e, args: e.k === 'call' ? e.args : [], lambda });
				continue;
			}
			if (t.t === 'op' && t.v === '[') {
				const idx = this.args('[', ']');
				e = this.node('index', start, { obj: e, idx: idx[0] ?? null, all: idx });
				continue;
			}
			if (t.t === 'op' && t.v === '!!') {
				this.i++;
				e = this.node('paren', start, { a: e });
				continue;
			}
			if (t.t === 'op' && (t.v === '++' || t.v === '--')) {
				this.i++;
				e = this.node('post', start, { op: t.v, a: e });
				continue;
			}
			return e;
		}
	}

	args(open, close) {
		const out = [];
		this.expect(open);
		for (;;) {
			this.nl();
			if (this.eat(close)) break;
			// named argument: f(key = 1)
			if (this.tok.t === 'id' && this.at('=', 1)) this.i += 2;
			if (this.at('*')) this.i++;
			const a = this.expr();
			if (a) out.push(a);
			this.nl();
			if (this.eat(',')) continue;
			if (!this.eat(close)) {
				this.errors.push({ line: this.tok.line, msg: `expected ${close}` });
				while (!this.at(close) && this.tok.t !== 'eof' && !this.at('}')) this.i++;
				this.eat(close);
			}
			break;
		}
		return out;
	}

	lambda() {
		const start = this.tok;
		this.expect('{');
		// parameters: { a, b -> }  { (k, v) -> }  { x: Int -> }
		const params = [];
		let j = this.i, ok = false;
		const names = [];
		for (; j < this.toks.length; j++) {
			const t = this.toks[j];
			if (t.t === 'nl' && names.length === 0) continue;
			if (t.t === 'op' && t.v === '->') {
				ok = true;
				break;
			}
			if (t.t === 'id') {
				const prev = this.toks[j - 1];
				if (!(prev.t === 'op' && (prev.v === ':' || prev.v === '.' || prev.v === '<'))) names.push(t.v);
				continue;
			}
			if (t.t === 'op' && [',', ':', '(', ')', '<', '>', '.', '?'].includes(t.v)) continue;
			break;
		}
		if (ok) {
			params.push(...names.filter((n) => n !== '_'));
			this.i = j + 1;
		}
		const body = this.statements();
		this.expect('}');
		return this.node('lambda', start, { params: ok ? params : ['it'], implicit: !ok, body });
	}

	primary() {
		const t = this.tok;
		if (t.t === 'num') {
			this.i++;
			return this.node('lit', t, { value: /^-?\d+$/.test(t.v) ? Number(t.v) : /^0[xX]/.test(t.v) ? Number(t.v.replace(/[lLuU]+$/, '')) : NaN, raw: t.v });
		}
		if (t.t === 'str' || t.t === 'chr') {
			this.i++;
			return this.node('lit', t, { value: t.v, str: true });
		}
		if (t.t === 'op' && t.v === '(') {
			this.i++;
			this.nl();
			const a = this.expr();
			this.nl();
			this.expect(')');
			return a ? this.node('paren', t, { a }) : null;
		}
		if (t.t === 'op' && t.v === '{') return this.lambda();
		if (t.t === 'op' && t.v === '::') {
			this.i++;
			if (this.tok.t === 'id') this.i++;
			return this.node('ref', t, {});
		}
		if (t.t !== 'id') return null;
		switch (t.v) {
			case 'this':
			case 'super':
				this.i++;
				return this.node('this', t, {});
			case 'null':
			case 'true':
			case 'false':
				this.i++;
				return this.node('lit', t, { value: t.v === 'null' ? null : t.v === 'true' });
			case 'if': {
				this.i++;
				this.expect('(');
				this.nl();
				const cond = this.expr();
				this.nl();
				this.expect(')');
				const then = this.controlBody();
				let orelse = null;
				const save = this.i;
				this.nl();
				if (this.eat('else')) orelse = this.controlBody();
				else this.i = save;
				return this.node('if', t, { cond, then, orelse });
			}
			case 'when': {
				this.i++;
				let subject = null;
				if (this.at('(')) {
					this.i++;
					if (this.at('val')) {
						this.i += 2;
						if (this.eat(':')) this.type();
						this.expect('=');
					}
					subject = this.expr();
					this.expect(')');
				}
				this.nl();
				this.expect('{');
				const branches = [];
				this.nl();
				while (!this.at('}') && this.tok.t !== 'eof') {
					const before = this.i;
					const conds = [];
					if (!this.eat('else')) {
						do {
							this.nl();
							if (this.at('in') || this.at('is') || (this.at('!') && (this.at('in', 1) || this.at('is', 1)))) {
								if (this.at('!')) this.i++;
								const isIs = this.next().v === 'is';
								if (isIs) this.type();
								else conds.push(this.expr());
							} else conds.push(this.expr());
							this.nl();
						} while (this.eat(','));
					}
					this.expect('->');
					const body = this.controlBody();
					branches.push({ conds, body });
					this.nl();
					if (this.i === before) this.i++;
				}
				this.expect('}');
				return this.node('when', t, { subject, branches });
			}
			case 'try': {
				this.i++;
				const body = this.block();
				const handlers = [];
				for (;;) {
					const save = this.i;
					this.nl();
					if (this.eat('catch')) {
						this.expect('(');
						const name = this.tok.t === 'id' ? this.next().v : '_';
						if (this.eat(':')) this.type();
						this.expect(')');
						handlers.push({ name, body: this.block() });
						continue;
					}
					if (this.eat('finally')) {
						handlers.push({ name: null, body: this.block() });
						continue;
					}
					this.i = save;
					break;
				}
				return this.node('try', t, { body, handlers });
			}
			case 'return':
			case 'throw':
			case 'break':
			case 'continue': {
				this.i++;
				let a = null;
				if ((t.v === 'return' || t.v === 'throw') && this.tok.t !== 'nl' && !this.at('}') && !this.at(';') && !this.at(')') && this.tok.t !== 'eof') a = this.expr();
				return this.node('jump', t, { kw: t.v, a });
			}
			case 'object': {
				this.i++;
				if (this.eat(':')) {
					do {
						this.nl();
						this.type();
						if (this.at('(')) this.skipBalanced('(', ')');
					} while (this.eat(','));
				}
				const members = [];
				this.nl();
				if (this.at('{')) {
					this.i++;
					this.nl();
					while (!this.at('}') && this.tok.t !== 'eof') {
						const before = this.i;
						const d = this.declaration(false);
						if (d) members.push(d);
						if (this.i === before) this.i++;
						this.nl();
					}
					this.expect('}');
				}
				return this.node('class', t, { kind: 'object', name: null, ctor: [], members });
			}
			case 'fun': {
				// anonymous function
				return this.funDecl();
			}
			default:
				break;
		}
		if (KEYWORDS.has(t.v) && !['init', 'constructor', 'companion'].includes(t.v)) return null;
		this.i++;
		const n = this.node('name', t, { n: t.v });
		if (this.at('<') && this.looksLikeTypeArgs()) this.typeArgs();
		return n;
	}
}

export function parse(source) {
	const p = new Parser(source);
	const file = p.file();
	file.errors = p.errors;
	link(file, null);
	return file;
}

// ------------------------------------------------------------------ walking

const CHILD_KEYS = ['decls', 'members', 'body', 'expr', 'init', 'a', 'b', 'obj', 'idx', 'all', 'fn', 'args', 'lambda', 'cond', 'then', 'orelse', 'iter', 'target', 'value', 'subject'];

function children(n) {
	const out = [];
	for (const k of CHILD_KEYS) {
		const v = n[k];
		if (!v) continue;
		if (Array.isArray(v)) for (const x of v) x && typeof x === 'object' && x.k && out.push(x);
		else if (typeof v === 'object' && v.k) out.push(v);
	}
	if (n.k === 'when') for (const b of n.branches) out.push(...b.conds, b.body);
	if (n.k === 'try') for (const h of n.handlers) out.push(h.body);
	if (n.k === 'block' || n.k === 'lambda') return out; // body already included
	return out;
}

function link(n, parent) {
	n.parent = parent;
	for (const c of children(n)) {
		if (c.parent === undefined || c.parent === null || c.parent === parent) link(c, n);
	}
}

export function each(n, cb) {
	if (!n) return;
	cb(n);
	for (const c of children(n)) each(c, cb);
}

const strip = (n) => {
	while (n && n.k === 'paren') n = n.a;
	return n;
};

// ------------------------------------------------------------------ detect

const isPublic = (src, fn) => !/\b(private|protected)\s+(?:[a-z]+\s+)*fun\b/.test(src.slice(Math.max(0, fn.s - 60), fn.s + 3).split('\n').at(-1));

function facadeName(pkg) {
	return (pkg ? pkg + '.' : '') + 'SolutionKt';
}

/** How to run the file: a Solution method, a design class, top-level functions or main(). */
export function detect(source) {
	const file = parse(source);
	const pkg = file.pkg;
	const q = (n) => (pkg ? `${pkg}.${n}` : n);
	const classes = file.decls.filter((d) => d.k === 'class' && d.name);
	const fns = file.decls.filter((d) => d.k === 'fun');
	const params = (f) => f.params.map((p) => ({ name: p.name, annotation: p.annotation }));
	const base = { lang: 'kotlin', facade: facadeName(pkg) };

	const solution = classes.find((c) => c.name === 'Solution');
	if (solution) {
		const methods = solution.members.filter((m) => m.k === 'fun' && !m.ctor && isPublic(source, m));
		if (methods.length) {
			const called = new Set();
			each(solution, (n) => {
				if (n.k === 'call') {
					const f = strip(n.fn);
					if (f?.k === 'name') called.add(f.n);
					if (f?.k === 'member' && strip(f.obj)?.k === 'this') called.add(f.name);
				}
			});
			const m = methods.find((x) => !called.has(x.name)) ?? methods.at(-1);
			return { mode: 'solution', className: q('Solution'), method: m.name, params: params(m), methods: methods.map((x) => x.name), ...base };
		}
	}
	if (fns.some((f) => f.name === 'main')) return { mode: 'script', params: [], ...base };
	if (fns.length) {
		const called = new Set();
		for (const f of fns) each(f, (n) => n.k === 'call' && strip(n.fn)?.k === 'name' && strip(n.fn).n !== f.name && called.add(strip(n.fn).n));
		const entry = fns.find((f) => !called.has(f.name)) ?? fns[0];
		return { mode: 'solution', method: entry.name, params: params(entry), methods: fns.map((f) => f.name), ...base };
	}
	const design = classes.filter((c) => c.kind === 'class' && c.members.some((m) => m.k === 'fun' && !m.ctor) && !['ListNode', 'TreeNode'].includes(c.name));
	if (design.length) {
		const c = design.at(-1);
		const second = c.members.find((m) => m.k === 'fun' && m.ctor);
		return {
			mode: 'design',
			className: q(c.name),
			params: [],
			ctor: (c.ctor.length || !second ? c.ctor : second.params).map((p) => p.name),
			methods: c.members.filter((m) => m.k === 'fun' && !m.ctor && isPublic(source, m)).map((m) => m.name),
			...base
		};
	}
	return { mode: 'script', params: [], ...base };
}

/** Whether the file defines LeetCode's ListNode / TreeNode itself (then the prelude is left out). */
export function definesNodes(source) {
	const file = parse(source);
	const names = new Set();
	each(file, (n) => n.k === 'class' && n.name && names.add(n.name));
	return { ListNode: names.has('ListNode'), TreeNode: names.has('TreeNode') };
}

// ------------------------------------------------------------------ analyze

const METHOD_ALIASES = {
	add: 'append', addLast: 'append', offer: 'append', offerLast: 'append', push: 'append',
	removeLast: 'pop', pollLast: 'pop', removeFirst: 'popleft', poll: 'popleft', pollFirst: 'popleft',
	addFirst: 'appendleft', offerFirst: 'appendleft', removeAt: 'pop', put: 'put'
};
const COMPARE = new Set(['<', '>', '<=', '>=', '==', '!=']);
const BIT_WORDS = new Set(['and', 'or', 'xor', 'shl', 'shr', 'ushr', 'inv']);
const NOT_FIELDS = new Set(['size', 'length', 'lastIndex', 'indices']);
const HEAP_TYPES = new Set(['PriorityQueue']);
const NOT_OWNERS = new Set(['Math', 'System', 'println', 'Integer', 'Long', 'Collections', 'Arrays', 'maxOf', 'minOf']);

/** Marks bare names that mean a property of `this` (class fields used without `this.`). */
function markSelf(file) {
	const visitClass = (c) => {
		const props = new Set(c.ctor.filter((p) => p.prop).map((p) => p.name));
		for (const m of c.members) if (m.k === 'var') for (const n of m.names) props.add(n);
		const ctorParams = new Set(c.ctor.filter((p) => !p.prop).map((p) => p.name));
		for (const m of c.members) {
			if (m.k === 'class') {
				visitClass(m);
				continue;
			}
			const locals = new Set();
			if (m.k === 'fun') for (const p of m.params) locals.add(p.name);
			if (m.k === 'init' || m.k === 'var') for (const p of ctorParams) locals.add(p);
			each(m, (n) => {
				if (n.k === 'var') for (const x of n.names) locals.add(x);
				if (n.k === 'for') for (const x of n.vars) locals.add(x);
				if (n.k === 'lambda') for (const x of n.params) locals.add(x);
				if (n.k === 'fun' && n !== m) for (const p of n.params) locals.add(p.name);
				if (n.k === 'try') for (const h of n.handlers) h.name && locals.add(h.name);
			});
			each(m, (n) => {
				if (n.k === 'name' && props.has(n.n) && !locals.has(n.n)) {
					const p = n.parent;
					// not the name of a call (a method), not a member name
					if (p && p.k === 'call' && p.fn === n) return;
					n.self = true;
				}
			});
		}
	};
	each(file, (n) => n.k === 'class' && n.parent?.k === 'file' && visitClass(n));
}

function simpleName(n) {
	n = strip(n);
	if (!n) return null;
	if (n.k === 'name') return n.self ? `this.${n.n}` : n.n;
	if (n.k === 'member' && !NOT_FIELDS.has(n.name)) {
		const o = strip(n.obj);
		if (o?.k === 'this') return `this.${n.name}`;
		if (o?.k === 'name' && !o.self) return `${o.n}.${n.name}`;
	}
	return null;
}

function baseName(n) {
	n = strip(n);
	while (n && n.k === 'index') n = strip(n.obj);
	return simpleName(n);
}

function rexpr(n) {
	n = strip(n);
	if (!n) return null;
	switch (n.k) {
		case 'name':
			return n.self ? { attr: { n: 'this' }, f: n.n } : { n: n.n };
		case 'this':
			return { n: 'this' };
		case 'lit':
			if (n.str) return { c: n.value };
			return Number.isInteger(n.value) ? { c: n.value } : null;
		case 'un':
			if (n.op === '-') {
				const a = rexpr(n.a);
				return a ? { op: 'neg', a } : null;
			}
			return null;
		case 'bin': {
			const ops = { '+': '+', '-': '-', '*': '*', '/': '//' };
			if (ops[n.op]) {
				const a = rexpr(n.a), b = rexpr(n.b);
				return a && b ? { op: ops[n.op], a, b } : null;
			}
			if ((n.op === 'shr' || n.op === 'ushr') && strip(n.b)?.k === 'lit' && Number.isInteger(strip(n.b).value)) {
				const a = rexpr(n.a);
				return a ? { op: '//', a, b: { c: 2 ** strip(n.b).value } } : null;
			}
			return null;
		}
		case 'index': {
			const a = rexpr(n.obj), i = rexpr(n.idx);
			return a && i ? { sub: a, i } : null;
		}
		case 'member': {
			if (NOT_FIELDS.has(n.name)) return null;
			const a = rexpr(n.obj);
			return a ? { attr: a, f: n.name } : null;
		}
		case 'call': {
			// Pair(a, b) and a to b read like tuples
			const f = strip(n.fn);
			if (f?.k === 'name' && (f.n === 'Pair' || f.n === 'intArrayOf') && n.args.length >= 2) {
				const items = n.args.map(rexpr);
				return items.every(Boolean) ? { tup: items } : null;
			}
			return null;
		}
		default:
			return null;
	}
}

function indexNames(s) {
	s = strip(s);
	if (!s) return [];
	if (s.k === 'name') return [simpleName(s)];
	if (s.k === 'bin' && (s.op === '+' || s.op === '-')) {
		const sides = [strip(s.a), strip(s.b)];
		if (!sides.some((x) => x?.k === 'lit' && typeof x.value === 'number')) return [];
		return sides.filter((x) => x?.k === 'name').map(simpleName);
	}
	return [];
}

const isStore = (n) => {
	const p = n.parent;
	if (!p) return false;
	if (p.k === 'assign' && p.target === n) return true;
	if ((p.k === 'un' || p.k === 'post') && (p.op === '++' || p.op === '--')) return true;
	return false;
};

function frameName(f) {
	if (f.k === 'lambda') return '<lambda>';
	if (f.ctor) return 'constructor';
	return f.name;
}

/** The body statements of an if/while branch, for its first and last line. */
function bodyLines(b) {
	if (!b) return null;
	if (b.k === 'block') {
		if (!b.body.length) return [b.line, b.endLine];
		return [b.body[0].line, b.body.at(-1).endLine];
	}
	return [b.line, b.endLine];
}

export function analyze(source) {
	const file = parse(source);
	markSelf(file);
	const a = {
		indexVars: {}, gridVars: {}, methods: {}, heaps: [], sortLike: [], dpLike: [], builtFrom: {}, mids: [], bitOps: false,
		conds: {}, loops: [], funcs: [], recursive: [], params: {}, lines: {}, lineCount: source.split('\n').length, names: []
	};
	const line = (n) => {
		const k = String(n.line);
		return (a.lines[k] ??= { subs: [], lookups: [], dp: [], calls: [] });
	};
	const add = (d, k, v) => {
		const list = (d[k] ??= []);
		if (!list.some((x) => JSON.stringify(x) === JSON.stringify(v))) list.push(v);
	};
	const moves = new Set(), computes = new Set(), compares = new Set();
	const subsOf = (n, name) => {
		const out = [];
		each(n, (x) => x.k === 'index' && baseName(x) === name && out.push(x));
		return out;
	};
	const heapTarget = (value, target) => {
		const v = strip(value);
		if (v?.k !== 'call') return;
		const f = strip(v.fn);
		if (f?.k === 'name' && HEAP_TYPES.has(f.n) && target && !a.heaps.includes(target)) a.heaps.push(target);
	};
	const midOf = (target, value) => {
		if (!target || !value) return;
		let divides = false;
		const names = [];
		each(value, (x) => {
			if (x.k === 'bin' && (x.op === '/' || x.op === 'shr' || x.op === 'ushr')) {
				const b = strip(x.b);
				if (b?.k === 'lit' && (b.value === 2 || b.value === 1)) divides = true;
			}
			if (x.k === 'name' && !(x.parent?.k === 'call' && x.parent.fn === x)) {
				const nm = simpleName(x);
				if (!names.includes(nm)) names.push(nm);
			}
		});
		if (divides && names.length === 2 && !names.includes(target)) a.mids.push({ mid: target, lo: names[0], hi: names[1] });
	};

	each(file, (n) => {
		if (n.k === 'name' && !a.names.includes(n.n)) a.names.push(n.n);
		if (n.k === 'var') for (const x of n.names) if (!a.names.includes(x)) a.names.push(x);

		if (n.k === 'index' && n.idx) {
			const b = simpleName(n.obj);
			if (b) for (const nm of indexNames(n.idx)) nm && add(a.indexVars, b, nm);
			const inner = strip(n.obj);
			if (inner?.k === 'index' && inner.idx) {
				const g = simpleName(inner.obj);
				const r = strip(inner.idx), c = strip(n.idx);
				if (g && r?.k === 'name' && c?.k === 'name') add(a.gridVars, g, [simpleName(r), simpleName(c)]);
			}
			const c = rexpr(n.obj), i = rexpr(n.idx);
			if (c && i) line(n).subs.push({ c, i, store: isStore(n) });
		} else if (n.k === 'call') {
			const f = strip(n.fn);
			if (f?.k === 'member') {
				const owner = simpleName(f.obj);
				const m = f.name;
				if (owner && !NOT_OWNERS.has(owner)) {
					add(a.methods, owner, METHOD_ALIASES[m] ?? m);
					if (['get', 'getOrDefault', 'getOrElse', 'getOrPut', 'containsKey', 'contains'].includes(m) && n.args.length) {
						const k = rexpr(n.args[0]), c = rexpr(f.obj);
						if (k && c) line(n).lookups.push({ c, k, how: m.startsWith('get') ? 'get' : 'in' });
					}
				}
			} else if (f?.k === 'name') line(n).calls.push(f.n);
		} else if (n.k === 'bin') {
			if (n.op === 'in' || n.op === '!in') {
				const key = rexpr(n.a), c = rexpr(n.b);
				const right = strip(n.b);
				// `x in 0 until n` is a range check, not a lookup
				if (key && c && !(right?.k === 'bin' && ['..', '..<', 'until', 'downTo'].includes(right.op))) line(n).lookups.push({ c, k: key, how: 'in' });
			}
			if (COMPARE.has(n.op)) {
				for (const s of [n.a, n.b]) if (strip(s)?.k === 'index') {
					const b = baseName(s);
					if (b) compares.add(b);
				}
			}
			if (BIT_WORDS.has(n.op)) a.bitOps = true;
		} else if (n.k === 'member' && n.name === 'inv') a.bitOps = true;

		if ((n.k === 'fun' && (n.body || n.expr)) || n.k === 'lambda') {
			const name = frameName(n);
			if (!a.funcs.includes(name)) a.funcs.push(name);
			a.params[name] = n.k === 'lambda' ? n.params : n.params.map((p) => p.name);
			if (n.k === 'fun') {
				each(n.body ?? n.expr, (c) => {
					if (c.k !== 'call') return;
					const e = strip(c.fn);
					const nm = e?.k === 'name' ? e.n : e?.k === 'member' && strip(e.obj)?.k === 'this' ? e.name : null;
					if (nm === name && !a.recursive.includes(name)) a.recursive.push(name);
				});
			}
		}
		if (n.k === 'class' && n.ctor.length) a.params.constructor ??= n.ctor.map((p) => p.name);
		if (n.k === 'for' || n.k === 'while' || n.k === 'do') a.loops.push(n.line);

		if ((n.k === 'if' || n.k === 'while') && n.cond) {
			const elif = n.k === 'if' && n.parent?.k === 'if' && n.parent.orelse === n;
			const body = bodyLines(n.k === 'if' ? n.then : n.body);
			let orelse = null;
			if (n.k === 'if' && n.orelse) {
				const e = n.orelse;
				orelse = e.k === 'block' ? (e.body[0]?.line ?? e.line) : e.line;
			}
			a.conds[String(n.cond.line)] = {
				text: source.slice(n.cond.s, n.cond.e),
				kind: n.k === 'while' ? 'while' : elif ? 'elif' : 'if',
				body: body ?? [n.line, n.endLine],
				orelse
			};
		}

		// assignments into containers: sorting moves, DP computations, built-from links
		if (n.k === 'assign') {
			const aug = n.op !== '=';
			const t = strip(n.target);
			if (t?.k === 'index') {
				const x = baseName(t);
				if (x) {
					const readsSelf = subsOf(n.value, x).length > 0;
					const others = new Set();
					each(n.value, (s) => {
						if (s.k === 'index') {
							const b = baseName(s);
							if (b && b !== x) others.add(b);
						}
					});
					if (aug) {
						if (readsSelf) {
							computes.add(x);
							line(n).dp.push(x);
						}
					} else if (readsSelf) {
						const v = strip(n.value);
						const pure = v && (v.k === 'index' || v.k === 'name' || v.k === 'lit');
						if (pure) moves.add(x);
						else {
							computes.add(x);
							line(n).dp.push(x);
						}
					}
					for (const o of others) add(a.builtFrom, x, o);
				}
			}
			if (t && (t.k === 'name' || t.k === 'member')) {
				const nm = simpleName(t);
				if (n.op === '=') {
					heapTarget(n.value, nm);
					if (t.k === 'name') midOf(nm, n.value);
				}
			}
		}
		if (n.k === 'var' && n.names.length === 1 && n.init) {
			const inClass = n.parent?.k === 'class';
			const nm = inClass ? `this.${n.names[0]}` : n.names[0];
			heapTarget(n.init, nm);
			if (!inClass) midOf(n.names[0], n.init);
		}
	});

	a.sortLike = [...moves].filter((x) => compares.has(x)).sort();
	a.dpLike = [...computes].sort();
	a.loops = [...new Set(a.loops)].sort((x, y) => x - y);
	return a;
}
