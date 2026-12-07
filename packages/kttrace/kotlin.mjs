// Runs Kotlin for the extension's worker: finds a JDK, fetches the Kotlin compiler once, keeps it
// loaded in a small compile server, then traces the compiled program under the Java debugger
// (java/vestigium/Trace.java). Results have the same shape as vestigium.py's run().
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, delimiter, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { analyze, definesNodes, detect } from './analyze.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const KOTLIN = '2.5.0';
const MAVEN = 'https://repo1.maven.org/maven2';
/** The compiler and what it needs at run time (kotlin-compiler-embeddable's dependencies). */
const JARS = [
	['org/jetbrains/kotlin', 'kotlin-compiler-embeddable', KOTLIN],
	['org/jetbrains/kotlin', 'kotlin-stdlib', KOTLIN],
	['org/jetbrains/kotlin', 'kotlin-script-runtime', KOTLIN],
	['org/jetbrains/kotlin', 'kotlin-daemon-embeddable', KOTLIN],
	['org/jetbrains/kotlin', 'kotlin-build-tools-api', KOTLIN],
	['org/jetbrains/kotlin', 'kotlin-reflect', '1.6.10'],
	['org/jetbrains/kotlinx', 'kotlinx-coroutines-core-jvm', '1.8.0'],
	['org/jetbrains', 'annotations', '13.0']
];
const SOURCES = ['Json.java', 'Driver.java', 'Trace.java', 'Compile.java'];
/** The debugger stops a run after this long, before the extension's 10-second kill. */
const TRACE_SECONDS = 8;

export const JDK_HELP =
	'Kotlin needs a Java Development Kit (JDK) 17 or newer. Install one (for example Temurin from adoptium.net, or `brew install openjdk@21`), make sure `java -version` works in a terminal or set JAVA_HOME, then reload VS Code.';

const exe = (name) => (process.platform === 'win32' ? `${name}.exe` : name);

function javaVersion(java) {
	const r = spawnSync(java, ['-version'], { encoding: 'utf8', timeout: 15000 });
	if (r.error || r.status !== 0) return null;
	const m = /version "(\d+)(?:\.(\d+))?/.exec(r.stderr + r.stdout);
	if (!m) return null;
	return m[1] === '1' ? Number(m[2]) : Number(m[1]);
}

function hasModule(java, mod) {
	const r = spawnSync(java, ['--list-modules'], { encoding: 'utf8', timeout: 15000 });
	return !r.error && r.status === 0 && r.stdout.split('\n').some((l) => l.startsWith(mod + '@') || l.trim() === mod);
}

/** A JDK with the debugger (jdk.jdi) and javac: from javaHome, JAVA_HOME, PATH or macOS's java_home. */
export function findJdk(javaHome) {
	const homes = [javaHome, process.env.JAVA_HOME, process.env.JDK_HOME].filter(Boolean);
	if (process.platform === 'darwin' && existsSync('/usr/libexec/java_home')) {
		const r = spawnSync('/usr/libexec/java_home', ['-v', '17+'], { encoding: 'utf8', timeout: 15000 });
		if (r.status === 0 && r.stdout.trim()) homes.push(r.stdout.trim());
	}
	const candidates = homes.map((h) => ({ java: join(h, 'bin', exe('java')), javac: join(h, 'bin', exe('javac')) }));
	// whatever `java` is on PATH; javac is usually beside it
	const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['java'], { encoding: 'utf8' });
	for (const p of (which.stdout ?? '').split(/\r?\n/).filter(Boolean)) {
		let real = p;
		try {
			real = spawnSync(process.platform === 'win32' ? 'cmd' : 'readlink', process.platform === 'win32' ? ['/c', 'echo', p] : ['-f', p], { encoding: 'utf8' }).stdout.trim() || p;
		} catch {
			// keep p
		}
		candidates.push({ java: real, javac: join(dirname(real), exe('javac')) });
	}
	const problems = [];
	for (const c of candidates) {
		if (!existsSync(c.java)) continue;
		const v = javaVersion(c.java);
		if (v === null) continue;
		if (v < 17) {
			problems.push(`${c.java} is Java ${v}`);
			continue;
		}
		if (!existsSync(c.javac) || !hasModule(c.java, 'jdk.jdi')) {
			problems.push(`${c.java} is a Java runtime without the developer tools`);
			continue;
		}
		return { ...c, version: v };
	}
	throw new Error(JDK_HELP + (problems.length ? ` (Found: ${problems.join('; ')}.)` : ''));
}

/** Fetches a file, retrying when Maven Central says "too many requests" or the network drops. */
async function download(url) {
	let last = null;
	for (let attempt = 0; attempt < 5; attempt++) {
		if (attempt) await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
		try {
			const res = await fetch(url);
			if (res.ok) return Buffer.from(await res.arrayBuffer());
			last = new Error(`could not download ${url}: HTTP ${res.status}`);
			if (res.status !== 429 && res.status < 500) break;
		} catch (e) {
			last = new Error(`could not download ${url}: ${e.cause?.message ?? e.message}`);
		}
	}
	throw last;
}

/** Downloads the Kotlin compiler into storage once, checking each jar against Maven Central's SHA-1. */
export async function ensureCompiler(storage, onStatus = () => {}) {
	const dir = join(storage, `kotlin-${KOTLIN}`);
	mkdirSync(dir, { recursive: true });
	const files = [];
	let told = false;
	for (const [group, name, version] of JARS) {
		const jar = `${name}-${version}.jar`;
		const file = join(dir, jar);
		files.push(file);
		if (existsSync(file)) continue;
		if (!told) {
			onStatus(`Downloading the Kotlin ${KOTLIN} compiler (about 65 MB, only the first time)…`);
			told = true;
		}
		const url = `${MAVEN}/${group}/${name}/${version}/${jar}`;
		const [body, sha] = await Promise.all([download(url), download(url + '.sha1').then((b) => b.toString('utf8').trim().split(/\s+/)[0])]);
		const got = createHash('sha1').update(body).digest('hex');
		if (got !== sha) throw new Error(`${jar} did not match its checksum; try again`);
		writeFileSync(file + '.part', body);
		renameSync(file + '.part', file);
	}
	return { dir, jars: files, stdlib: files[1] };
}

/** Compiles the tracer's Java files with the user's JDK, once per version of those files. */
export function ensureTracer(storage, jdk, javaDir = join(here, 'java', 'vestigium')) {
	const hash = createHash('sha1');
	for (const f of SOURCES) hash.update(readFileSync(join(javaDir, f)));
	const dir = join(storage, `tracer-${hash.digest('hex').slice(0, 12)}`);
	if (existsSync(join(dir, 'vestigium', 'Trace.class'))) return dir;
	mkdirSync(dir, { recursive: true });
	const r = spawnSync(jdk.javac, ['--release', '17', '-nowarn', '-d', dir, ...SOURCES.map((f) => join(javaDir, f))], { encoding: 'utf8', timeout: 120000 });
	if (r.status !== 0) throw new Error(`could not build the Kotlin tracer: ${r.stderr || r.error}`);
	return dir;
}

/** One long-lived JVM with the compiler loaded; requests are answered in order. */
class CompileServer {
	constructor(jdk, tracerDir, jars) {
		this.proc = spawn(jdk.java, ['-Xss8m', '-XX:+UseSerialGC', '-Xshare:auto', '-cp', tracerDir, 'vestigium.Compile', ...jars], { stdio: ['pipe', 'pipe', 'pipe'] });
		this.queue = [];
		this.dead = null;
		this.ready = new Promise((resolve, reject) => {
			this.onReady = resolve;
			this.onFail = reject;
		});
		let err = '';
		this.proc.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
		this.proc.on('exit', (code) => {
			this.dead = `the Kotlin compiler stopped (exit ${code}) ${err.replace(/Picked up [^\n]*\n/g, '').trim()}`;
			this.onFail(new Error(this.dead));
			for (const q of this.queue.splice(0)) q.reject(new Error(this.dead));
		});
		this.proc.on('error', (e) => this.onFail(e));
		createInterface({ input: this.proc.stdout }).on('line', (l) => {
			let msg;
			try {
				msg = JSON.parse(l);
			} catch {
				return;
			}
			if (msg.ready) return this.onReady();
			this.queue.shift()?.resolve(msg);
		});
	}
	async compile(args) {
		await this.ready;
		if (this.dead) throw new Error(this.dead);
		return new Promise((resolve, reject) => {
			this.queue.push({ resolve, reject });
			this.proc.stdin.write(JSON.stringify({ args }) + '\n');
		});
	}
	dispose() {
		this.proc.kill();
	}
}

// ------------------------------------------------------------------ source preparation

/** java.util names LeetCode's Kotlin lets you use without importing them. */
const JAVA_UTIL = ['PriorityQueue', 'TreeMap', 'TreeSet', 'Stack', 'LinkedList', 'Queue', 'Deque', 'Collections', 'Arrays', 'BitSet', 'LinkedHashSet', 'LinkedHashMap', 'Random'];
const PRELUDE_NODES = {
	ListNode: 'class ListNode(var `val`: Int) {\n    var next: ListNode? = null\n}\n',
	TreeNode: 'class TreeNode(var `val`: Int) {\n    var left: TreeNode? = null\n    var right: TreeNode? = null\n}\n'
};

/**
 * Adds the imports LeetCode adds, on line 1 so every line number stays the same.
 * Returns the text and how many characters line 1 moved right.
 */
export function withImports(source) {
	const code = source.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"/g, '');
	const imported = new Set([...code.matchAll(/^\s*import\s+([\w.]+)(?:\.\*)?/gm)].map((m) => m[1].split('.').at(-1)));
	const own = new Set([...code.matchAll(/\b(?:class|object|interface|typealias)\s+(\w+)/g)].map((m) => m[1]));
	const wanted = JAVA_UTIL.filter((n) => new RegExp(`\\b${n}\\b`).test(code) && !imported.has(n) && !own.has(n) && !/^(LinkedHashSet|LinkedHashMap)$/.test(n));
	const imports = [...wanted.map((n) => `import java.util.${n}`), 'import kotlin.math.*'];
	const prefix = imports.join('; ') + '; ';
	const lines = source.split('\n');
	const pkg = /^(\s*package\s+[\w.]+)(\s*;)?/.exec(lines[0]);
	if (pkg) {
		const head = pkg[0];
		lines[0] = `${pkg[1]}; ${prefix}${lines[0].slice(head.length)}`;
		return { text: lines.join('\n'), shift: prefix.length + 2 - (pkg[2]?.length ?? 0), shiftFrom: pkg[1].length };
	}
	// a package on a later line (after comments): imports must follow it, so leave the file alone
	if (/^\s*package\s/m.test(code)) return { text: source, shift: 0, shiftFrom: 0 };
	lines[0] = prefix + lines[0];
	return { text: lines.join('\n'), shift: prefix.length, shiftFrom: 0 };
}

/** The first compiler error in solution.kt as { line, col, msg }. */
export function firstError(messages, shift = { shift: 0, shiftFrom: 0 }) {
	const re = /(?:^|\n)[^\n]*?solution\.kt:(\d+):(\d+): error: ([^\n]*)/g;
	const m = re.exec(messages);
	if (!m) return null;
	const line = Number(m[1]);
	let col = Number(m[2]);
	if (line === 1 && col > shift.shiftFrom + shift.shift) col -= shift.shift;
	return { line, col, msg: m[3].trim() };
}

function prune(runs, keep = 30) {
	try {
		const dirs = readdirSync(runs).map((d) => ({ d, t: statSync(join(runs, d)).mtimeMs })).sort((a, b) => b.t - a.t);
		for (const { d } of dirs.slice(keep)) rmSync(join(runs, d), { recursive: true, force: true });
	} catch {
		// nothing to tidy
	}
}

// ------------------------------------------------------------------ the runner

export function createKotlin({ storage, onStatus = () => {}, javaHome } = {}) {
	let setup = null;
	let server = null;

	async function prepare() {
		setup ??= (async () => {
			const jdk = findJdk(javaHome);
			const compiler = await ensureCompiler(storage, onStatus);
			const tracer = ensureTracer(storage, jdk);
			return { jdk, compiler, tracer };
		})().catch((e) => {
			setup = null;
			throw e;
		});
		return setup;
	}

	async function compile(source) {
		const s = await prepare();
		const nodes = definesNodes(source);
		const prelude = Object.entries(PRELUDE_NODES).filter(([n]) => !nodes[n]).map(([, t]) => t).join('\n');
		const shifted = withImports(source);
		const key = createHash('sha1').update(KOTLIN).update('\0').update(shifted.text).update('\0').update(prelude).digest('hex').slice(0, 16);
		const runs = join(storage, 'runs');
		const dir = join(runs, key);
		const out = join(dir, 'out');
		if (existsSync(join(dir, 'ok'))) return { s, dir, out, error: null };
		rmSync(dir, { recursive: true, force: true });
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, 'solution.kt'), shifted.text);
		const files = [join(dir, 'solution.kt')];
		if (prelude) {
			writeFileSync(join(dir, 'Prelude.kt'), '// LeetCode\'s definitions\n' + prelude);
			files.push(join(dir, 'Prelude.kt'));
		}
		if (!server || server.dead) {
			onStatus('Starting the Kotlin compiler…');
			server = new CompileServer(s.jdk, s.tracer, s.compiler.jars);
		}
		const res = await server.compile([...files, '-d', out, '-no-stdlib', '-no-reflect', '-cp', s.compiler.stdlib, '-jvm-target', '17', '-nowarn', '-Xsuppress-version-warnings']);
		if (!res.ok) {
			const err = firstError(res.messages, shifted);
			rmSync(dir, { recursive: true, force: true });
			if (err) return { s, dir, out, error: err };
			throw new Error(res.messages.replace(/^warning:[^\n]*\n?/gm, '').trim() || 'the Kotlin compiler failed');
		}
		writeFileSync(join(dir, 'ok'), '');
		prune(runs);
		return { s, dir, out, error: null };
	}

	function trace(s, dir, out, req, lineCount, maxSteps) {
		const reqFile = join(dir, `request-${process.pid}-${Date.now()}.json`);
		writeFileSync(reqFile, JSON.stringify(req));
		const cp = [out, s.compiler.stdlib, s.tracer].join(delimiter);
		return new Promise((resolve, reject) => {
			const p = spawn(s.jdk.java, ['-Xss4m', '-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1', '-Xshare:auto', '-cp', s.tracer, 'vestigium.Trace', cp, reqFile, 'solution.kt', String(lineCount), String(maxSteps), String(TRACE_SECONDS), 'watch'], {
				stdio: ['pipe', 'pipe', 'pipe']
			});
			const chunks = [];
			let err = '';
			p.stdout.on('data', (d) => chunks.push(d));
			p.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
			p.on('error', reject);
			p.on('close', (code) => {
				rmSync(reqFile, { force: true });
				const text = Buffer.concat(chunks).toString('utf8');
				try {
					resolve(JSON.parse(text));
				} catch {
					reject(new Error(`the Kotlin tracer stopped (exit ${code}): ${err.replace(/Picked up [^\n]*\n/g, '').trim().slice(0, 600)}`));
				}
			});
		});
	}

	return {
		detect: (source) => detect(source),
		/** Compiles (cached), then calls started() and traces. Same result shape as the other languages. */
		async run(source, info, inputs = {}, maxSteps = 2000, started = () => {}) {
			info = info && info.mode ? info : detect(source);
			// Inputs are checked first: a fresh file with empty boxes answers at once, before compiling.
			const req = { mode: info.mode, facade: info.facade };
			if (info.mode === 'solution') {
				const params = info.params ?? [];
				for (const p of params) {
					try {
						JSON.parse((inputs[p.name] ?? '').trim());
					} catch (e) {
						return { inputError: { param: p.name, msg: `could not read ${p.name}: ${(inputs[p.name] ?? '').trim() ? e.message : 'empty input'}` } };
					}
				}
				Object.assign(req, { className: info.className ?? info.facade, method: info.method, params: params.map((p) => p.name), args: params.map((p) => inputs[p.name]) });
			} else if (info.mode === 'design') {
				Object.assign(req, { operations: inputs.operations ?? '', arguments: inputs.arguments ?? '' });
			}
			const c = await compile(source);
			if (c.error) return { syntaxError: c.error };
			started();
			const r = await trace(c.s, c.dir, c.out, req, source.split('\n').length, maxSteps);
			if (r.inputError) return { inputError: r.inputError };
			return { steps: r.steps, error: r.error, stdout: r.stdout, analysis: analyze(source), info };
		},
		/** Gets the JDK, compiler and tracer ready without running anything. */
		prepare,
		dispose() {
			server?.dispose();
			server = null;
		}
	};
}

export { analyze, detect };
