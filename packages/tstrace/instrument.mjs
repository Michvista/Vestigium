// TypeScript (and JavaScript) side of Vestigium: the same jobs vestigium.py does for Python.
//
//   instrument(source) -> JavaScript that reports every statement to the runtime (runtime.mjs)
//   detect(source)     -> solution function / Solution class / design class / script
//   analyze(source)    -> the same Analysis object vestigium.py produces
//
// Instrumentation is done as text edits on the original source, positioned with the
// TypeScript parser, and then compiled with ts.transpileModule. Line numbers therefore always
// refer to the user's file.
import ts from 'typescript';

const FILE = 'solution.ts';

export function parse(source) {
	return ts.createSourceFile(FILE, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

const lineOf = (sf, pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;
const startLine = (sf, n) => lineOf(sf, n.getStart(sf));

/** The first syntax error, as { line, col, msg }, or null. */
export function syntaxError(source) {
	const out = ts.transpileModule(source, {
		fileName: FILE,
		reportDiagnostics: true,
		compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
	});
	const d = (out.diagnostics ?? []).find((x) => x.category === ts.DiagnosticCategory.Error && x.start !== undefined);
	if (!d) return null;
	const sf = parse(source);
	const lc = sf.getLineAndCharacterOfPosition(d.start);
	return { line: lc.line + 1, col: lc.character + 1, msg: ts.flattenDiagnosticMessageText(d.messageText, '\n') };
}

// ------------------------------------------------------------------ names in scope

function bindingNames(name, out = []) {
	if (!name) return out;
	if (ts.isIdentifier(name)) out.push(name.text);
	else if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name)) {
		for (const el of name.elements) if (!ts.isOmittedExpression(el)) bindingNames(el.name, out);
	}
	return out;
}

const isFunctionLike = (n) =>
	ts.isFunctionDeclaration(n) ||
	ts.isFunctionExpression(n) ||
	ts.isArrowFunction(n) ||
	ts.isMethodDeclaration(n) ||
	ts.isConstructorDeclaration(n) ||
	ts.isGetAccessorDeclaration(n) ||
	ts.isSetAccessorDeclaration(n);

/** Names declared directly in a list of statements (let/const/var/class, not nested blocks). */
function declaredIn(statements) {
	const out = [];
	for (const s of statements) {
		if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) bindingNames(d.name, out);
		else if (ts.isClassDeclaration(s) && s.name) out.push(s.name.text);
	}
	return out;
}

/** `var` declarations anywhere in a function body, not inside nested functions. */
function hoistedVars(body) {
	const out = [];
	const walk = (n) => {
		if (n !== body && isFunctionLike(n)) return;
		if (ts.isVariableDeclarationList(n) && !(n.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const))) {
			for (const d of n.declarations) bindingNames(d.name, out);
		}
		ts.forEachChild(n, walk);
	};
	walk(body);
	return out;
}

/** What a function is called in the call stack. */
export function frameName(n) {
	if (ts.isConstructorDeclaration(n)) return 'constructor';
	if (n.name && (ts.isIdentifier(n.name) || ts.isPrivateIdentifier(n.name))) return n.name.text;
	if (n.name && ts.isStringLiteral(n.name)) return n.name.text;
	const p = n.parent;
	if (p && ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
	if (p && ts.isPropertyAssignment(p) && ts.isIdentifier(p.name)) return p.name.text;
	if (p && ts.isPropertyDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
	if (p && ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
		const l = p.left;
		if (ts.isIdentifier(l)) return l.text;
		if (ts.isPropertyAccessExpression(l)) return l.name.text;
	}
	return 'lambda';
}

/** Functions whose statements are traced: block bodies, not async, not generators. */
function traced(n) {
	if (!isFunctionLike(n) || !n.body || !ts.isBlock(n.body)) return false;
	if (n.asteriskToken) return false;
	if (n.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)) return false;
	return true;
}

// ------------------------------------------------------------------ instrumentation

const SKIP = new Set([
	ts.SyntaxKind.FunctionDeclaration,
	ts.SyntaxKind.ClassDeclaration,
	ts.SyntaxKind.InterfaceDeclaration,
	ts.SyntaxKind.TypeAliasDeclaration,
	ts.SyntaxKind.EmptyStatement,
	ts.SyntaxKind.ImportDeclaration,
	ts.SyntaxKind.ModuleDeclaration
]);

/**
 * Turn the user's TypeScript into JavaScript that calls the runtime:
 *   __t(line, vars)        before each statement and on every loop test
 *   __enter / __leave      around each traced function, __ret on its return values
 *   __iter(line, vars, it) wraps for-of / for-in so each iteration is a step
 * `entry` is the name the driver needs afterwards (a function or a class), captured
 * into __exports.entry before the module frame ends.
 */
export function instrument(source, entry) {
	const sf = parse(source);
	const edits = [];
	let seq = 0;
	const open = (pos, text) => edits.push({ pos, text, seq: seq++, close: false });
	const close = (pos, text) => edits.push({ pos, text, seq: seq++, close: true });

	// scope chain inside the current function: arrays of names
	const scopes = [];
	// > 0 while inside a function that has no frame (async, generator): nothing is traced there
	let untraced = 0;
	// outermost first, so parameters come before locals (as in Python's frames)
	const visible = () => {
		let from = scopes.length - 1;
		while (from > 0 && !scopes[from].fn) from--;
		const names = new Set();
		for (let i = from; i < scopes.length; i++) for (const n of scopes[i].names) names.add(n);
		return [...names].filter((x) => !x.startsWith('__'));
	};
	const getter = () => {
		const top = scopes.findLast((s) => s.fn);
		const parts = visible().map((n) => `${JSON.stringify(n)}: __v(() => ${n})`);
		if (top?.self) parts.push(`"this": __v(() => this)`);
		return `() => ({${parts.join(', ')}})`;
	};
	const trace = (line) => `__t(${line}, ${getter()})`;

	const withScope = (names, fn, cb) => {
		scopes.push({ names, fn: !!fn, self: fn?.self });
		cb();
		scopes.pop();
	};

	/** Trace a statement; a lone statement body (if/for without braces) gets braces. */
	function statement(s, braces) {
		if (SKIP.has(s.kind) || untraced) {
			visit(s);
			return;
		}
		if (ts.isBlock(s)) {
			block(s);
			return;
		}
		const start = s.getStart(sf);
		// loops record their header on every test (see loopTest and __iter), not here
		const loop = ts.isForStatement(s) || ts.isWhileStatement(s) || ts.isForOfStatement(s) || ts.isForInStatement(s);
		if (braces) open(start, '{ ');
		// `else if`: the inner if is traced as its own line, like Python's elif
		if (!loop) open(start, `${trace(startLine(sf, s))}; `);
		visit(s);
		if (braces) close(s.end, ' }');
	}

	function statements(list) {
		for (const s of list) statement(s, false);
	}

	function block(b) {
		withScope(declaredIn(b.statements), null, () => statements(b.statements));
	}

	function body(n) {
		// a lone statement as a body (if (x) return y;)
		if (!n) return;
		if (ts.isBlock(n)) block(n);
		else statement(n, true);
	}

	function loopTest(expr, line) {
		if (untraced) return visit(expr);
		open(expr.getStart(sf), `(${trace(line)}, `);
		visit(expr);
		close(expr.end, ')');
	}

	function fnBody(n) {
		const names = [...bindingNames(null)];
		for (const p of n.parameters) bindingNames(p.name, names);
		names.push(...hoistedVars(n.body));
		const self = ts.isMethodDeclaration(n) || ts.isConstructorDeclaration(n) || ts.isGetAccessorDeclaration(n) || ts.isSetAccessorDeclaration(n);
		const b = n.body;
		const bodyStart = b.getStart(sf) + 1; // after {
		open(bodyStart, ` const __F = __enter(${JSON.stringify(frameName(n))}); try {`);
		withScope(names, { self }, () => {
			withScope(declaredIn(b.statements), null, () => statements(b.statements));
		});
		close(b.end - 1, ` } catch (__e) { __exc(__F, __e); throw __e; } finally { __leave(__F); } `);
	}

	function visit(n) {
		if (isFunctionLike(n)) {
			// parameters' default values etc. are not traced
			if (traced(n)) {
				const saved = untraced;
				untraced = 0;
				fnBody(n);
				untraced = saved;
			} else if (n.body && !ts.isBlock(n.body)) visit(n.body); // expression arrow: look inside for nested functions
			else if (n.body) {
				untraced++;
				ts.forEachChild(n.body, visit);
				untraced--;
			}
			return;
		}
		if (ts.isClassDeclaration(n) || ts.isClassExpression(n)) {
			for (const m of n.members) {
				if (isFunctionLike(m)) visit(m);
				else ts.forEachChild(m, visit);
			}
			return;
		}
		// strip `export` so the result runs as a plain script
		if (ts.canHaveModifiers?.(n)) {
			for (const m of ts.getModifiers(n) ?? []) {
				if (m.kind === ts.SyntaxKind.ExportKeyword) {
					open(m.getStart(sf), '/*');
					close(m.end, '*/');
				}
			}
		}
		if (ts.isReturnStatement(n) && n.expression && !untraced && scopes.some((s) => s.fn)) {
			open(n.expression.getStart(sf), '__ret(__F, ');
			visit(n.expression);
			close(n.expression.end, ')');
			return;
		}
		if (ts.isIfStatement(n)) {
			visit(n.expression);
			body(n.thenStatement);
			if (n.elseStatement) {
				if (ts.isIfStatement(n.elseStatement)) statement(n.elseStatement, true);
				else body(n.elseStatement);
			}
			return;
		}
		if (ts.isWhileStatement(n)) {
			loopTest(n.expression, startLine(sf, n));
			body(n.statement);
			return;
		}
		if (ts.isDoStatement(n)) {
			body(n.statement);
			loopTest(n.expression, lineOf(sf, n.expression.getStart(sf)));
			return;
		}
		if (ts.isForStatement(n)) {
			const names = n.initializer && ts.isVariableDeclarationList(n.initializer) ? n.initializer.declarations.flatMap((d) => bindingNames(d.name)) : [];
			withScope(names, null, () => {
				if (n.initializer) visit(n.initializer);
				if (n.condition) loopTest(n.condition, startLine(sf, n));
				else {
					const semi = n.getChildren(sf).find((c) => c.kind === ts.SyntaxKind.SemicolonToken);
					open(semi.end, ` (${trace(startLine(sf, n))}, true)`);
				}
				if (n.incrementor) visit(n.incrementor);
				body(n.statement);
			});
			return;
		}
		if ((ts.isForOfStatement(n) || ts.isForInStatement(n)) && !untraced) {
			const line = startLine(sf, n);
			const g = getter(); // the loop variable is not visible in the iterable's scope
			const names = ts.isVariableDeclarationList(n.initializer) ? n.initializer.declarations.flatMap((d) => bindingNames(d.name)) : [];
			if (ts.isForInStatement(n)) {
				const kw = n.getChildren(sf).find((c) => c.kind === ts.SyntaxKind.InKeyword);
				open(kw.getStart(sf), '/*');
				close(kw.end, '*/of');
				open(n.expression.getStart(sf), `__iter(${line}, ${g}, __keys(`);
				visit(n.expression);
				close(n.expression.end, '))');
			} else {
				open(n.expression.getStart(sf), `__iter(${line}, ${g}, `);
				visit(n.expression);
				close(n.expression.end, ')');
			}
			withScope(names, null, () => body(n.statement));
			return;
		}
		if (ts.isCaseClause(n) || ts.isDefaultClause(n)) {
			if (ts.isCaseClause(n)) visit(n.expression);
			withScope(declaredIn(n.statements), null, () => statements(n.statements));
			return;
		}
		if (ts.isTryStatement(n)) {
			block(n.tryBlock);
			if (n.catchClause) {
				const names = n.catchClause.variableDeclaration ? bindingNames(n.catchClause.variableDeclaration.name) : [];
				withScope(names, null, () => block(n.catchClause.block));
			}
			if (n.finallyBlock) block(n.finallyBlock);
			return;
		}
		if (ts.isLabeledStatement(n)) {
			body(n.statement);
			return;
		}
		if (ts.isBlock(n)) {
			block(n);
			return;
		}
		ts.forEachChild(n, visit);
	}

	// the module frame
	const top = declaredIn(sf.statements).concat(hoistedVars(sf));
	open(0, `const __F = __enter("<module>"); try {\n`);
	withScope(top, { self: false }, () => withScope([], null, () => statements(sf.statements)));
	const capture = entry ? `\n;__exports.entry = (typeof ${entry} === "undefined" ? undefined : ${entry});` : '';
	close(source.length, `${capture}\n} catch (__e) { __exc(__F, __e); throw __e; } finally { __leave(__F); }\n`);

	// apply: at one position, closes first (innermost first), then opens (outermost first)
	edits.sort((a, b) => a.pos - b.pos || (a.close === b.close ? (a.close ? b.seq - a.seq : a.seq - b.seq) : a.close ? -1 : 1));
	let out = '';
	let at = 0;
	for (const e of edits) {
		out += source.slice(at, e.pos) + e.text;
		at = e.pos;
	}
	out += source.slice(at);

	const js = ts.transpileModule(out, {
		fileName: FILE,
		compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, removeComments: false, useDefineForClassFields: true }
	}).outputText;
	return js;
}

// ------------------------------------------------------------------ shape of the code

const textOf = (sf, n) => (n ? n.getText(sf) : '');

export function detect(source) {
	const sf = parse(source);
	const fns = [];
	const classes = [];
	let calls = false;
	for (const s of sf.statements) {
		if (ts.isFunctionDeclaration(s) && s.name && s.body) fns.push(s);
		else if (ts.isClassDeclaration(s) && s.name) classes.push(s);
		else if (ts.isVariableStatement(s)) {
			for (const d of s.declarationList.declarations) {
				if (d.initializer && (ts.isFunctionExpression(d.initializer) || ts.isArrowFunction(d.initializer)) && ts.isIdentifier(d.name)) fns.push(d.initializer);
				else if (d.initializer && !ts.isLiteralExpression(d.initializer)) calls = true;
			}
		} else if (ts.isExpressionStatement(s)) calls = true;
		else if (!ts.isInterfaceDeclaration(s) && !ts.isTypeAliasDeclaration(s) && !ts.isImportDeclaration(s) && !ts.isEmptyStatement(s)) calls = true;
	}
	const params = (f) => f.parameters.map((p) => ({ name: bindingNames(p.name).join(','), annotation: textOf(sf, p.type) }));

	const solution = classes.find((c) => c.name.text === 'Solution');
	if (solution) {
		const methods = solution.members.filter((m) => ts.isMethodDeclaration(m) && m.name && !m.name.getText(sf).startsWith('_') && !m.modifiers?.some((x) => x.kind === ts.SyntaxKind.PrivateKeyword));
		if (methods.length) {
			const called = new Set();
			const walk = (n) => {
				if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) called.add(n.expression.name.text);
				ts.forEachChild(n, walk);
			};
			walk(solution);
			const m = methods.find((x) => !called.has(x.name.getText(sf))) ?? methods.at(-1);
			return { mode: 'solution', className: 'Solution', method: m.name.getText(sf), params: params(m), methods: methods.map((x) => x.name.getText(sf)), lang: 'typescript' };
		}
	}
	if (fns.length && !calls) {
		const names = fns.map(frameName);
		const called = new Set();
		for (const f of fns) {
			const walk = (n) => {
				if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text !== frameName(f)) called.add(n.expression.text);
				ts.forEachChild(n, walk);
			};
			walk(f);
		}
		const entry = fns.find((f) => !called.has(frameName(f))) ?? fns[0];
		return { mode: 'solution', method: frameName(entry), params: params(entry), methods: names, lang: 'typescript' };
	}
	if (classes.length && !calls && !fns.length) {
		const design = classes.filter((c) => c.members.some((m) => ts.isMethodDeclaration(m)));
		if (design.length) {
			const c = design.at(-1);
			const ctor = c.members.find((m) => ts.isConstructorDeclaration(m));
			return {
				mode: 'design',
				className: c.name.text,
				params: [],
				ctor: ctor ? ctor.parameters.map((p) => bindingNames(p.name).join(',')) : [],
				methods: c.members.filter((m) => ts.isMethodDeclaration(m)).map((m) => m.name.getText(sf)),
				lang: 'typescript'
			};
		}
	}
	return { mode: 'script', params: [], lang: 'typescript' };
}

// ------------------------------------------------------------------ static analysis

const strip = (n) => {
	while (n && (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n) || ts.isTypeAssertionExpression?.(n) || ts.isSatisfiesExpression?.(n))) n = n.expression;
	return n;
};

const isMathCall = (n, names) =>
	ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && ts.isIdentifier(n.expression.expression) && n.expression.expression.text === 'Math' && names.includes(n.expression.name.text);

/** Restricted expression (see model/types.ts RExpr): names, numbers, + - * //, indexing, fields. */
function rexpr(n) {
	n = strip(n);
	if (!n) return null;
	if (ts.isIdentifier(n)) return n.text === 'undefined' ? null : { n: n.text };
	if (n.kind === ts.SyntaxKind.ThisKeyword) return { n: 'this' };
	if (ts.isNumericLiteral(n)) {
		const v = Number(n.text);
		return Number.isInteger(v) ? { c: v } : null;
	}
	if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return { c: n.text };
	if (ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.MinusToken) {
		const a = rexpr(n.operand);
		return a ? { op: 'neg', a } : null;
	}
	if (ts.isBinaryExpression(n)) {
		const k = n.operatorToken.kind;
		const ops = { [ts.SyntaxKind.PlusToken]: '+', [ts.SyntaxKind.MinusToken]: '-', [ts.SyntaxKind.AsteriskToken]: '*' };
		if (ops[k]) {
			const a = rexpr(n.left), b = rexpr(n.right);
			return a && b ? { op: ops[k], a, b } : null;
		}
		// (a / b) | 0  and  a >> k  are integer division
		if (k === ts.SyntaxKind.BarToken && ts.isNumericLiteral(strip(n.right)) && strip(n.right).text === '0') {
			const inner = strip(n.left);
			if (ts.isBinaryExpression(inner) && inner.operatorToken.kind === ts.SyntaxKind.SlashToken) {
				const a = rexpr(inner.left), b = rexpr(inner.right);
				return a && b ? { op: '//', a, b } : null;
			}
		}
		if (k === ts.SyntaxKind.GreaterThanGreaterThanToken && ts.isNumericLiteral(strip(n.right))) {
			const a = rexpr(n.left);
			return a ? { op: '//', a, b: { c: 2 ** Number(strip(n.right).text) } } : null;
		}
		return null;
	}
	if (isMathCall(n, ['floor', 'trunc']) && n.arguments.length === 1) {
		const inner = strip(n.arguments[0]);
		if (ts.isBinaryExpression(inner) && inner.operatorToken.kind === ts.SyntaxKind.SlashToken) {
			const a = rexpr(inner.left), b = rexpr(inner.right);
			return a && b ? { op: '//', a, b } : null;
		}
		return null;
	}
	if (ts.isElementAccessExpression(n)) {
		const a = rexpr(n.expression), i = rexpr(n.argumentExpression);
		return a && i ? { sub: a, i } : null;
	}
	if (ts.isPropertyAccessExpression(n)) {
		if (n.name.text === 'length') return null;
		const a = rexpr(n.expression);
		return a ? { attr: a, f: n.name.text } : null;
	}
	return null;
}

/** nums -> 'nums', this.dp -> 'this.dp', grid[r] -> 'grid'. */
function baseName(n) {
	n = strip(n);
	while (n && ts.isElementAccessExpression(n)) n = strip(n.expression);
	return simpleName(n);
}

function simpleName(n) {
	n = strip(n);
	if (!n) return null;
	if (ts.isIdentifier(n)) return n.text;
	if (ts.isPropertyAccessExpression(n) && (ts.isIdentifier(n.expression) || n.expression.kind === ts.SyntaxKind.ThisKeyword)) {
		return `${n.expression.kind === ts.SyntaxKind.ThisKeyword ? 'this' : n.expression.text}.${n.name.text}`;
	}
	return null;
}

function indexNames(s) {
	s = strip(s);
	if (ts.isIdentifier(s)) return [s.text];
	if (ts.isBinaryExpression(s) && (s.operatorToken.kind === ts.SyntaxKind.PlusToken || s.operatorToken.kind === ts.SyntaxKind.MinusToken)) {
		const sides = [strip(s.left), strip(s.right)];
		if (!sides.some((x) => ts.isNumericLiteral(x))) return [];
		return sides.filter((x) => ts.isIdentifier(x)).map((x) => x.text);
	}
	return [];
}

const each = (n, cb) => {
	const walk = (x) => {
		cb(x);
		ts.forEachChild(x, walk);
	};
	walk(n);
};

const ASSIGN_OPS = new Set([
	ts.SyntaxKind.PlusEqualsToken, ts.SyntaxKind.MinusEqualsToken, ts.SyntaxKind.AsteriskEqualsToken, ts.SyntaxKind.SlashEqualsToken,
	ts.SyntaxKind.PercentEqualsToken, ts.SyntaxKind.AmpersandEqualsToken, ts.SyntaxKind.BarEqualsToken, ts.SyntaxKind.CaretEqualsToken,
	ts.SyntaxKind.LessThanLessThanEqualsToken, ts.SyntaxKind.GreaterThanGreaterThanEqualsToken, ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken,
	ts.SyntaxKind.AsteriskAsteriskEqualsToken, ts.SyntaxKind.QuestionQuestionEqualsToken, ts.SyntaxKind.BarBarEqualsToken, ts.SyntaxKind.AmpersandAmpersandEqualsToken
]);
const BIT_OPS = new Set([
	ts.SyntaxKind.AmpersandToken, ts.SyntaxKind.BarToken, ts.SyntaxKind.CaretToken, ts.SyntaxKind.LessThanLessThanToken,
	ts.SyntaxKind.GreaterThanGreaterThanToken, ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken, ts.SyntaxKind.AmpersandEqualsToken,
	ts.SyntaxKind.BarEqualsToken, ts.SyntaxKind.CaretEqualsToken, ts.SyntaxKind.LessThanLessThanEqualsToken, ts.SyntaxKind.GreaterThanGreaterThanEqualsToken
]);
const COMPARE = new Set([
	ts.SyntaxKind.LessThanToken, ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.LessThanEqualsToken, ts.SyntaxKind.GreaterThanEqualsToken,
	ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken
]);
/** Array methods under the names the pictures know from Python. */
const METHOD_ALIASES = { push: 'append', shift: 'popleft', unshift: 'appendleft', splice: 'insert', enqueue: 'append', dequeue: 'popleft' };
const PQ = new Set(['PriorityQueue', 'MinPriorityQueue', 'MaxPriorityQueue']);

const isStore = (n) => {
	const p = n.parent;
	if (!p) return false;
	if (ts.isBinaryExpression(p) && p.left === n && (p.operatorToken.kind === ts.SyntaxKind.EqualsToken || ASSIGN_OPS.has(p.operatorToken.kind))) return true;
	if ((ts.isPrefixUnaryExpression(p) || ts.isPostfixUnaryExpression(p)) && (p.operator === ts.SyntaxKind.PlusPlusToken || p.operator === ts.SyntaxKind.MinusMinusToken)) return true;
	if (ts.isArrayLiteralExpression(p) && ts.isBinaryExpression(p.parent) && p.parent.left === p) return true;
	return false;
};

export function analyze(source) {
	const sf = parse(source);
	const a = {
		indexVars: {}, gridVars: {}, methods: {}, heaps: [], sortLike: [], dpLike: [], builtFrom: {}, mids: [], bitOps: false,
		conds: {}, loops: [], funcs: [], recursive: [], params: {}, lines: {}, lineCount: source.split('\n').length, names: []
	};
	const line = (n) => {
		const k = String(startLine(sf, n));
		return (a.lines[k] ??= { subs: [], lookups: [], dp: [], calls: [] });
	};
	const add = (d, k, v) => {
		const list = (d[k] ??= []);
		if (!list.some((x) => JSON.stringify(x) === JSON.stringify(v))) list.push(v);
	};
	const moves = new Set(), computes = new Set(), compares = new Set();
	const subsOf = (n, name) => {
		const out = [];
		each(n, (x) => ts.isElementAccessExpression(x) && baseName(x) === name && out.push(x));
		return out;
	};

	each(sf, (n) => {
		if (ts.isIdentifier(n) && !a.names.includes(n.text) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)) a.names.push(n.text);

		if (ts.isElementAccessExpression(n)) {
			const b = simpleName(n.expression);
			if (b) for (const nm of indexNames(n.argumentExpression)) add(a.indexVars, b, nm);
			const inner = strip(n.expression);
			if (ts.isElementAccessExpression(inner)) {
				const g = simpleName(inner.expression);
				const r = strip(inner.argumentExpression), c = strip(n.argumentExpression);
				if (g && ts.isIdentifier(r) && ts.isIdentifier(c)) add(a.gridVars, g, [r.text, c.text]);
			}
			const c = rexpr(n.expression), i = rexpr(n.argumentExpression);
			if (c && i) line(n).subs.push({ c, i, store: isStore(n) });
		} else if (ts.isCallExpression(n)) {
			const f = strip(n.expression);
			if (ts.isPropertyAccessExpression(f)) {
				const owner = simpleName(f.expression);
				const m = f.name.text;
				if (owner && owner !== 'Math' && owner !== 'console') {
					add(a.methods, owner, METHOD_ALIASES[m] ?? m);
					if ((m === 'get' || m === 'has') && n.arguments.length) {
						const k = rexpr(n.arguments[0]), c = rexpr(f.expression);
						if (k && c) line(n).lookups.push({ c, k, how: m === 'get' ? 'get' : 'in' });
					}
				}
			} else if (ts.isIdentifier(f)) line(n).calls.push(f.text);
		} else if (ts.isNewExpression(n) && ts.isIdentifier(n.expression) && PQ.has(n.expression.text)) {
			const p = n.parent;
			const target = p && ts.isVariableDeclaration(p) ? simpleName(p.name) : p && ts.isBinaryExpression(p) ? simpleName(p.left) : p && ts.isPropertyDeclaration(p) && ts.isIdentifier(p.name) ? `this.${p.name.text}` : null;
			if (target && !a.heaps.includes(target)) a.heaps.push(target);
		} else if (ts.isBinaryExpression(n)) {
			const k = n.operatorToken.kind;
			if (k === ts.SyntaxKind.InKeyword) {
				const key = rexpr(n.left), c = rexpr(n.right);
				if (key && c) line(n).lookups.push({ c, k: key, how: 'in' });
			}
			if (COMPARE.has(k)) {
				for (const s of [n.left, n.right]) if (ts.isElementAccessExpression(strip(s))) {
					const b = baseName(s);
					if (b) compares.add(b);
				}
			}
			if (BIT_OPS.has(k)) a.bitOps = true;
		} else if (ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.TildeToken) a.bitOps = true;

		if (isFunctionLike(n) && n.body) {
			const name = frameName(n);
			if (!a.funcs.includes(name)) a.funcs.push(name);
			a.params[name] = n.parameters.flatMap((p) => bindingNames(p.name));
			each(n.body, (c) => {
				if (!ts.isCallExpression(c)) return;
				const e = strip(c.expression);
				const nm = ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) && e.expression.kind === ts.SyntaxKind.ThisKeyword ? e.name.text : null;
				if (nm === name && !a.recursive.includes(name)) a.recursive.push(name);
			});
		}
		if (ts.isForStatement(n) || ts.isForOfStatement(n) || ts.isForInStatement(n) || ts.isWhileStatement(n) || ts.isDoStatement(n)) a.loops.push(startLine(sf, n));

		if (ts.isIfStatement(n) || ts.isWhileStatement(n)) {
			const elif = ts.isIfStatement(n) && ts.isIfStatement(n.parent) && n.parent.elseStatement === n;
			const stmts = ts.isBlock(n.kind === ts.SyntaxKind.IfStatement ? n.thenStatement : n.statement) ? (n.thenStatement ?? n.statement).statements : [n.thenStatement ?? n.statement];
			const bodyNode = n.thenStatement ?? n.statement;
			const first = stmts[0] ?? bodyNode;
			const last = stmts.at(-1) ?? bodyNode;
			let orelse = null;
			if (ts.isIfStatement(n) && n.elseStatement) {
				const e = n.elseStatement;
				orelse = ts.isBlock(e) ? (e.statements[0] ? startLine(sf, e.statements[0]) : startLine(sf, e)) : startLine(sf, e);
			}
			a.conds[String(lineOf(sf, n.expression.getStart(sf)))] = {
				text: n.expression.getText(sf),
				kind: ts.isWhileStatement(n) ? 'while' : elif ? 'elif' : 'if',
				body: [startLine(sf, first), lineOf(sf, last.end)],
				orelse
			};
		}

		// assignments into containers: sorting moves, DP computations, built-from links
		if (ts.isBinaryExpression(n) && (n.operatorToken.kind === ts.SyntaxKind.EqualsToken || ASSIGN_OPS.has(n.operatorToken.kind))) {
			const aug = n.operatorToken.kind !== ts.SyntaxKind.EqualsToken;
			const left = strip(n.left);
			const value = n.right;
			const targets = ts.isArrayLiteralExpression(left) ? left.elements.map(strip) : [left];
			for (const t of targets) {
				if (!ts.isElementAccessExpression(t)) continue;
				const x = baseName(t);
				if (!x) continue;
				const readsSelf = subsOf(value, x).length > 0;
				const others = new Set();
				each(value, (s) => {
					if (ts.isElementAccessExpression(s)) {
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
					const v = strip(value);
					const parts = ts.isArrayLiteralExpression(v) ? v.elements.map(strip) : [v];
					const pure = parts.every((e) => ts.isElementAccessExpression(e) || ts.isIdentifier(e) || ts.isNumericLiteral(e) || ts.isStringLiteral(e));
					if (pure) moves.add(x);
					else {
						computes.add(x);
						line(n).dp.push(x);
					}
				}
				for (const o of others) add(a.builtFrom, x, o);
			}
		}

		// mid = Math.floor((lo + hi) / 2), mid = (lo + hi) >> 1, mid = lo + ((hi - lo) >> 1)
		const midOf = (target, value) => {
			if (!target || !value) return;
			let divides = false;
			const names = [];
			each(value, (x) => {
				if (isMathCall(x, ['floor', 'trunc'])) divides = true;
				if (ts.isBinaryExpression(x) && x.operatorToken.kind === ts.SyntaxKind.GreaterThanGreaterThanToken) divides = true;
				if (ts.isIdentifier(x) && x.text !== 'Math' && !(ts.isPropertyAccessExpression(x.parent) && x.parent.name === x) && !names.includes(x.text)) names.push(x.text);
			});
			if (divides && names.length === 2 && !names.includes(target)) a.mids.push({ mid: target, lo: names[0], hi: names[1] });
		};
		if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) midOf(n.name.text, n.initializer);
		if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(strip(n.left))) midOf(strip(n.left).text, n.right);
	});

	a.sortLike = [...moves].filter((x) => compares.has(x)).sort();
	a.dpLike = [...computes].sort();
	a.loops.sort((x, y) => x - y);
	return a;
}
