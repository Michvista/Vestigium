package vestigium;

import com.sun.jdi.*;
import com.sun.jdi.connect.Connector;
import com.sun.jdi.connect.LaunchingConnector;
import com.sun.jdi.event.*;
import com.sun.jdi.request.*;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.*;

/**
 * Runs the compiled Kotlin under the Java debugger and records the same steps the Python tracer
 * does: { event, ran, next, stack, heap, stdout, value?, error? }. A breakpoint on every line of
 * the user's file fires before that line runs, which is when Python's line hook fires.
 *
 * Usage: Trace <classpath> <request.json> <file name> <line count> <max steps> <seconds> [watch]
 * With "watch", the run stops when stdin closes (the extension went away).
 * Prints one JSON object: { steps, error, stdout, inputError? }.
 */
public final class Trace {
	static final int MAX_ITEMS = 200;

	final String file;
	final int lineCount;
	final int maxSteps;
	final long deadline;
	VirtualMachine vm;
	ThreadReference main;

	final List<String> steps = new ArrayList<>();
	String error = null;
	String stdout = "";
	int stdoutCount = -1;
	String inputParam = null;
	boolean finished = false;

	/** What each live frame ran last, keyed by its depth on the thread's stack. */
	static final class FrameState {
		Method method;
		Integer last;
		long lastIndex = -1;
		boolean errored;
	}

	final Map<Integer, FrameState> states = new HashMap<>();

	/** A frame's locals can only change while it runs, so frames below the top are read once. */
	static final class FrameVars {
		Method method;
		ObjectReference self;
		List<String> names = new ArrayList<>();
		List<Value> values = new ArrayList<>();
	}

	final Map<Integer, FrameVars> frameVars = new HashMap<>();
	final Map<ReferenceType, Boolean> userTypes = new HashMap<>();
	final Map<Method, Boolean> skipped = new HashMap<>();
	final Map<Long, String> immutable = new HashMap<>();
	final Map<Long, String> ids = new HashMap<>();
	final Map<ReferenceType, Kind> kinds = new HashMap<>();
	ClassType driver;

	Trace(String file, int lineCount, int maxSteps, double seconds) {
		this.file = file;
		this.lineCount = lineCount;
		this.maxSteps = maxSteps;
		this.deadline = System.nanoTime() + (long) (seconds * 1e9);
	}

	public static void main(String[] a) throws Exception {
		Trace t = new Trace(a[2], Integer.parseInt(a[3]), Integer.parseInt(a[4]), Double.parseDouble(a[5]));
		// If the extension goes away, stdin closes: stop the run with it.
		Thread watch = new Thread(() -> {
			try {
				while (System.in.read() >= 0) {}
			} catch (Exception ignored) {
				// closed
			}
			t.kill();
			System.exit(3);
		});
		watch.setDaemon(true);
		if (a.length > 6 && a[6].equals("watch")) watch.start();
		String out;
		try {
			out = t.run(a[0], a[1]);
		} finally {
			t.kill();
		}
		System.out.write(out.getBytes(StandardCharsets.UTF_8));
		System.out.flush();
		System.exit(0);
	}

	synchronized void kill() {
		try {
			if (vm != null) {
				Process p = vm.process();
				try {
					vm.exit(0);
				} catch (Exception ignored) {
					// already gone
				}
				if (p != null) p.destroyForcibly();
			}
		} catch (Exception ignored) {
			// nothing left to stop
		}
	}

	String run(String classpath, String request) throws Exception {
		LaunchingConnector lc = Bootstrap.virtualMachineManager().defaultConnector();
		Map<String, Connector.Argument> args = lc.defaultArguments();
		args.get("main").setValue("vestigium.Driver \"" + request + "\"");
		args.get("options").setValue("-cp \"" + classpath + "\" -Xss64m -XX:+UseSerialGC -XX:TieredStopAtLevel=1 -Xshare:auto -Dfile.encoding=UTF-8");
		args.get("suspend").setValue("true");
		vm = lc.launch(args);
		drain(vm.process().getInputStream());
		drain(vm.process().getErrorStream());

		EventRequestManager erm = vm.eventRequestManager();
		ClassPrepareRequest user = erm.createClassPrepareRequest();
		user.addSourceNameFilter(file);
		user.setSuspendPolicy(EventRequest.SUSPEND_ALL);
		user.enable();
		ClassPrepareRequest drv = erm.createClassPrepareRequest();
		drv.addClassFilter("vestigium.Driver");
		drv.setSuspendPolicy(EventRequest.SUSPEND_ALL);
		drv.enable();
		ExceptionRequest ex = erm.createExceptionRequest(null, true, true);
		ex.setSuspendPolicy(EventRequest.SUSPEND_ALL);
		ex.enable();

		EventQueue q = vm.eventQueue();
		vm.resume();
		loop:
		while (!finished) {
			long left = (deadline - System.nanoTime()) / 1_000_000;
			if (left <= 0) {
				timeUp();
				break;
			}
			EventSet set = q.remove(Math.min(left, 500));
			if (set == null) continue;
			for (Event e : set) {
				if (e instanceof VMDeathEvent || e instanceof VMDisconnectEvent) {
					finished = true;
					break loop;
				}
				try {
					handle(e);
				} catch (VMDisconnectedException gone) {
					finished = true;
					break loop;
				} catch (StepLimit stop) {
					error = "step_limit";
					readStdout();
					finished = true;
					break loop;
				}
				if (finished) break loop;
			}
			set.resume();
		}
		StringBuilder b = new StringBuilder(1 << 16);
		b.append("{\"steps\":[");
		for (int i = 0; i < steps.size(); i++) {
			if (i > 0) b.append(',');
			b.append(steps.get(i));
		}
		b.append("],\"error\":").append(error == null ? "null" : Json.quote(error));
		b.append(",\"stdout\":").append(Json.quote(stdout));
		if (inputParam != null) b.append(",\"inputError\":{\"param\":").append(Json.quote(inputParam)).append(",\"msg\":").append(Json.quote(error == null ? "" : error)).append('}');
		b.append("}\n");
		return b.toString();
	}

	void timeUp() {
		try {
			vm.suspend();
			readStdout();
		} catch (Exception ignored) {
			// the program is gone
		}
		error = "TimeoutError: the run took too long (the debugger stops it after a few seconds)";
	}

	static void drain(InputStream in) {
		Thread t = new Thread(() -> {
			byte[] buf = new byte[4096];
			try {
				while (in.read(buf) >= 0) {}
			} catch (Exception ignored) {
				// closed
			}
		});
		t.setDaemon(true);
		t.start();
	}

	static final class StepLimit extends RuntimeException {
		StepLimit() {
			super(null, null, false, false);
		}
	}

	// ------------------------------------------------------------------ events

	void handle(Event e) throws Exception {
		if (e instanceof ClassPrepareEvent cp) prepare(cp.referenceType());
		else if (e instanceof BreakpointEvent bp) {
			Method m = bp.location().method();
			if (driver != null && m.declaringType().equals(driver)) {
				done(bp.thread());
				return;
			}
			line(bp.thread(), bp.location());
		} else if (e instanceof MethodExitEvent mx) exit(mx);
		else if (e instanceof ExceptionEvent xe) exception(xe);
	}

	void prepare(ReferenceType t) throws Exception {
		EventRequestManager erm = vm.eventRequestManager();
		if (t.name().equals("vestigium.Driver")) {
			driver = (ClassType) t;
			for (Method m : t.methodsByName("done")) {
				BreakpointRequest r = erm.createBreakpointRequest(m.location());
				r.setSuspendPolicy(EventRequest.SUSPEND_ALL);
				r.enable();
			}
			return;
		}
		userTypes.put(t, true);
		int ctorLine = -1;
		for (Method m : t.methodsByName("<init>")) {
			try {
				for (Location l : m.allLineLocations()) ctorLine = ctorLine < 0 ? l.lineNumber() : Math.min(ctorLine, l.lineNumber());
			} catch (AbsentInformationException ignored) {
				// no lines
			}
		}
		boolean any = false;
		for (Method m : t.methods()) {
			if (m.isAbstract() || m.isNative() || skip(m, ctorLine)) continue;
			List<Location> locs;
			try {
				locs = m.allLineLocations();
			} catch (AbsentInformationException ignored) {
				continue;
			}
			for (Location l : locs) {
				if (l.lineNumber() < 1 || l.lineNumber() > lineCount) continue; // inlined library code
				BreakpointRequest r = erm.createBreakpointRequest(l);
				r.setSuspendPolicy(EventRequest.SUSPEND_ALL);
				r.enable();
				any = true;
			}
		}
		if (any) {
			MethodExitRequest r = erm.createMethodExitRequest();
			r.addClassFilter(t);
			r.setSuspendPolicy(EventRequest.SUSPEND_ALL);
			r.enable();
		}
	}

	static boolean lambda(String name) {
		return name.contains("$lambda") || name.startsWith("lambda$") || name.equals("invoke");
	}

	/** Methods the reader didn't write: property accessors, data class members, default-argument stubs. */
	boolean skip(Method m, int ctorLine) {
		Boolean known = skipped.get(m);
		if (known != null) return known;
		boolean s = decideSkip(m, ctorLine);
		skipped.put(m, s);
		return s;
	}

	boolean decideSkip(Method m, int ctorLine) {
		String n = m.name();
		if (n.equals("<clinit>")) return false;
		if (n.endsWith("$default") || n.startsWith("access$")) return true;
		if (m.isSynthetic() || m.isBridge()) return !lambda(n);
		Set<Integer> lines = new HashSet<>();
		try {
			for (Location l : m.allLineLocations()) lines.add(l.lineNumber());
		} catch (AbsentInformationException e) {
			return true;
		}
		if (n.equals("<init>")) return lines.size() <= 1; // class Solution { ... }: nothing to watch
		if (lines.size() == 1 && lines.contains(ctorLine)) return true; // data class members, constructor properties
		if (n.matches("(get|set|is)[A-Z].*") && lines.size() == 1) {
			byte[] code = m.bytecodes();
			return code.length <= 12;
		}
		return false;
	}

	boolean isUser(ReferenceType t) {
		Boolean u = userTypes.get(t);
		if (u != null) return u;
		boolean b;
		try {
			b = file.equals(t.sourceName());
		} catch (AbsentInformationException e) {
			b = false;
		}
		userTypes.put(t, b);
		return b;
	}

	boolean userFrame(StackFrame f) {
		Location l = f.location();
		Method m = l.method();
		if (!isUser(m.declaringType())) return false;
		Boolean s = skipped.get(m);
		return s == null || !s;
	}

	static String fnName(Method m) {
		String n = m.name();
		if (m.declaringType().name().contains("$$")) return "<lambda>"; // compareBy { ... } and other inlined lambdas
		if (n.equals("<init>")) return "constructor";
		if (n.equals("<clinit>")) return "<module>";
		if (lambda(n)) return "<lambda>";
		int d = n.lastIndexOf('$'); // a local function: maxDepth$dfs
		if (d >= 0 && d < n.length() - 1) {
			String tail = n.substring(d + 1);
			if (!tail.chars().allMatch(Character::isDigit)) return tail;
		}
		return n;
	}

	FrameState state(int depth, Method m) {
		FrameState s = states.get(depth);
		if (s == null || !s.method.equals(m)) {
			s = new FrameState();
			s.method = m;
			states.put(depth, s);
		}
		return s;
	}

	void line(ThreadReference th, Location loc) throws Exception {
		main = th;
		int depth = th.frameCount();
		FrameState s = state(depth, loc.method());
		int ln = loc.lineNumber();
		frameVars.keySet().removeIf((d) -> d >= depth);
		// the closing return of a constructor is filed under its first line: not a step of its own
		if (s.last != null && loc.method().isConstructor() && ln == loc.method().location().lineNumber()) return;
		// a line split into several pieces (around inlined code) is still one step
		if (s.last != null && s.last == ln && loc.codeIndex() > s.lastIndex) {
			s.lastIndex = loc.codeIndex();
			return;
		}
		snap(th, "line", s.last, ln, null, null);
		s.last = ln;
		s.lastIndex = loc.codeIndex();
	}

	void exit(MethodExitEvent e) throws Exception {
		Method m = e.method();
		if (!isUser(m.declaringType()) || Boolean.TRUE.equals(skipped.get(m))) return;
		ThreadReference th = e.thread();
		int depth = th.frameCount();
		FrameState s = states.get(depth);
		if (s != null && s.method.equals(m) && s.last != null) {
			Value v = s.errored ? null : e.returnValue();
			snap(th, "return", s.last, null, v == null || v instanceof VoidValue ? NULL : v, null);
		}
		states.keySet().removeIf((d) -> d >= depth);
		frameVars.keySet().removeIf((d) -> d >= depth);
	}

	static final Value NULL = null;

	void exception(ExceptionEvent e) throws Exception {
		ThreadReference th = e.thread();
		Location at = e.location();
		Location catcher = e.catchLocation();
		boolean thrownHere = isUser(at.declaringType());
		boolean caughtHere = catcher != null && isUser(catcher.declaringType());
		boolean escapes = catcher == null || catcher.declaringType().name().startsWith("vestigium.Driver") || catcher.declaringType().name().startsWith("jdk.internal.reflect") || catcher.declaringType().name().startsWith("java.lang.reflect");
		if (!thrownHere && !caughtHere && !escapes) return; // the library handled its own exception
		List<StackFrame> frames = th.frames();
		int top = -1;
		for (int i = 0; i < frames.size(); i++) {
			if (userFrame(frames.get(i))) {
				top = i;
				break;
			}
		}
		if (top < 0) return;
		int total = frames.size();
		// frames between the throw and the handler end with the exception
		int catchDepth = -1;
		if (catcher != null) {
			for (int i = 0; i < frames.size(); i++) {
				if (frames.get(i).location().method().equals(catcher.method())) {
					catchDepth = total - i;
					break;
				}
			}
		}
		for (Map.Entry<Integer, FrameState> s : states.entrySet()) if (s.getKey() > catchDepth) s.getValue().errored = true;
		final int cd = catchDepth;
		frameVars.keySet().removeIf((d) -> d >= cd);
		FrameState s = states.get(total - top);
		ObjectReference exc = e.exception();
		String msg = null;
		try {
			Field f = ((ClassType) exc.referenceType()).fieldByName("detailMessage");
			Value mv = f == null ? null : exc.getValue(f);
			if (mv instanceof StringReference sr) msg = sr.value();
		} catch (Exception ignored) {
			// no message
		}
		String name = exc.referenceType().name();
		name = name.substring(name.lastIndexOf('.') + 1);
		if (name.equals("StackOverflowError")) msg = "too much recursion";
		snap(th, "exception", s == null ? null : s.last, null, null, msg == null || msg.isEmpty() ? name : name + ": " + msg);
	}

	void done(ThreadReference th) throws Exception {
		readStdout();
		Field ef = driver.fieldByName("ERROR"), pf = driver.fieldByName("INPUT_PARAM");
		Value ev = driver.getValue(ef), pv = driver.getValue(pf);
		if (ev instanceof StringReference s && error == null) error = s.value();
		if (pv instanceof StringReference s) inputParam = s.value();
		finished = true;
	}

	void readStdout() {
		try {
			if (driver == null) return;
			ObjectReference cap = (ObjectReference) driver.getValue(driver.fieldByName("OUT"));
			ReferenceType ct = cap.referenceType();
			int count = ((IntegerValue) cap.getValue(ct.fieldByName("count"))).value();
			if (count == stdoutCount) return;
			ArrayReference buf = (ArrayReference) cap.getValue(ct.fieldByName("buf"));
			byte[] bytes = new byte[count];
			if (count > 0) {
				List<Value> vals = buf.getValues(0, count);
				for (int i = 0; i < count; i++) bytes[i] = ((ByteValue) vals.get(i)).value();
			}
			stdout = new String(bytes, StandardCharsets.UTF_8);
			stdoutCount = count;
		} catch (Exception ignored) {
			// keep what we had
		}
	}

	// ------------------------------------------------------------------ snapshots

	int heapSize;

	void snap(ThreadReference th, String event, Integer ran, Integer next, Value value, String err) throws Exception {
		if (steps.size() >= maxSteps) throw new StepLimit();
		if (System.nanoTime() > deadline) {
			timeUp();
			finished = true;
			return;
		}
		readStdout();
		Map<String, String> heap = new LinkedHashMap<>();
		List<StackFrame> frames = th.frames();
		StringBuilder stack = new StringBuilder("[");
		boolean firstFrame = true;
		for (int i = frames.size() - 1; i >= 0; i--) {
			StackFrame f = frames.get(i);
			if (!userFrame(f)) continue;
			Method m = f.location().method();
			int depth = frames.size() - i;
			FrameVars fv = frameVars.get(depth);
			if (fv == null || !fv.method.equals(m)) {
				fv = read(f, m);
				frameVars.put(depth, fv);
			}
			StringBuilder vars = new StringBuilder("{");
			boolean first = true;
			if (fv.self != null) {
				String enc = enc(fv.self, heap);
				if (enc != null) {
					vars.append("\"this\":").append(enc);
					first = false;
				}
			}
			for (int k = 0; k < fv.names.size(); k++) {
				String enc = enc(fv.values.get(k), heap);
				if (enc == null) continue;
				if (!first) vars.append(',');
				first = false;
				vars.append(Json.quote(fv.names.get(k))).append(':').append(enc);
			}
			vars.append('}');
			if (!firstFrame) stack.append(',');
			firstFrame = false;
			stack.append("{\"fn\":").append(Json.quote(fnName(m))).append(",\"vars\":").append(vars).append('}');
		}
		stack.append(']');
		String val = event.equals("return") ? Objects.requireNonNullElse(enc(value, heap), "{\"v\":null}") : null;
		StringBuilder b = new StringBuilder(256);
		b.append("{\"event\":\"").append(event).append("\",\"ran\":").append(ran).append(",\"next\":").append(next);
		b.append(",\"stack\":").append(stack).append(",\"heap\":{");
		boolean first = true;
		for (Map.Entry<String, String> h : heap.entrySet()) {
			if (!first) b.append(',');
			first = false;
			b.append('"').append(h.getKey()).append("\":").append(h.getValue());
		}
		b.append("},\"stdout\":").append(Json.quote(stdout));
		if (val != null) b.append(",\"value\":").append(val);
		if (err != null) b.append(",\"error\":").append(Json.quote(err));
		b.append('}');
		steps.add(b.toString());
	}

	FrameVars read(StackFrame f, Method m) {
		FrameVars fv = new FrameVars();
		fv.method = m;
		if (!m.isStatic() && !lambda(m.name()) && !m.declaringType().name().contains("$$")) fv.self = f.thisObject();
		List<LocalVariable> locals;
		try {
			locals = f.visibleVariables();
		} catch (AbsentInformationException ex) {
			locals = List.of();
		}
		List<LocalVariable> shown = new ArrayList<>();
		for (LocalVariable lv : locals) {
			String n = lv.name();
			if (n.indexOf('$') >= 0 || n.startsWith("<") || n.equals("this")) continue;
			shown.add(lv);
		}
		if (!shown.isEmpty()) {
			Map<LocalVariable, Value> vals = f.getValues(shown);
			for (LocalVariable lv : shown) {
				fv.names.add(lv.name());
				fv.values.add(vals.get(lv));
			}
		}
		return fv;
	}

	// ------------------------------------------------------------------ values, encoded the Python way

	enum Kind { BOX, REF, ARRAY_LIST, VECTOR, AS_LIST, SINGLETON_LIST, SINGLETON_SET, SINGLETON_MAP, EMPTY_LIST, EMPTY_SET, EMPTY_MAP, LINKED_LIST, KDEQUE, JDEQUE, HASH_MAP, LINKED_MAP, TREE_MAP, HASH_SET, TREE_SET, PQ, PAIR, TRIPLE, BUILDER, RANGE, SKIP, OBJECT, OTHER }

	String oid(ObjectReference o) {
		return ids.computeIfAbsent(o.uniqueID(), (k) -> "o" + ids.size());
	}

	static String scalar(String json) {
		return "{\"v\":" + json + "}";
	}

	static String num(double d) {
		if (Double.isNaN(d)) return scalar("\"nan\"");
		if (Double.isInfinite(d)) return scalar(d > 0 ? "\"inf\"" : "\"-inf\"");
		return scalar(Json.quote(Double.toString(d)));
	}

	static String num(long n) {
		return Math.abs(n) <= (1L << 53) ? scalar(Long.toString(n)) : scalar(Json.quote(Long.toString(n)));
	}

	String prim(Value v) {
		if (v instanceof BooleanValue b) return scalar(Boolean.toString(b.value()));
		if (v instanceof CharValue c) return scalar(Json.quote(String.valueOf(c.value())));
		if (v instanceof DoubleValue d) return num(d.value());
		if (v instanceof FloatValue d) return num(d.value());
		if (v instanceof LongValue l) return num(l.value());
		if (v instanceof PrimitiveValue p) return num(p.longValue());
		return scalar("null");
	}

	Kind kind(ReferenceType t) {
		Kind k = kinds.get(t);
		if (k == null) {
			k = classify(t);
			kinds.put(t, k);
		}
		return k;
	}

	Kind classify(ReferenceType t) {
		if (isUser(t) || t.name().equals("ListNode") || t.name().equals("TreeNode")) {
			if (t.name().contains("$lambda") || t.name().contains("$$Lambda")) return Kind.SKIP;
			return Kind.OBJECT;
		}
		if (t instanceof ClassType ct) {
			for (InterfaceType it : ct.allInterfaces()) {
				String n = it.name();
				if (n.startsWith("kotlin.jvm.functions.Function") || n.equals("java.util.Comparator") || n.equals("kotlin.Function")) return Kind.SKIP;
			}
			for (ClassType c = ct; c != null; c = c.superclass()) {
				Kind k = switch (c.name()) {
					case "java.lang.Integer", "java.lang.Long", "java.lang.Short", "java.lang.Byte", "java.lang.Character", "java.lang.Boolean", "java.lang.Double", "java.lang.Float" -> Kind.BOX;
					case "java.util.ArrayList" -> Kind.ARRAY_LIST;
					case "java.util.Vector" -> Kind.VECTOR;
					case "java.util.Arrays$ArrayList" -> Kind.AS_LIST;
					case "java.util.Collections$SingletonList" -> Kind.SINGLETON_LIST;
					case "java.util.Collections$SingletonSet" -> Kind.SINGLETON_SET;
					case "java.util.Collections$SingletonMap" -> Kind.SINGLETON_MAP;
					case "kotlin.collections.EmptyList" -> Kind.EMPTY_LIST;
					case "kotlin.collections.EmptySet" -> Kind.EMPTY_SET;
					case "kotlin.collections.EmptyMap" -> Kind.EMPTY_MAP;
					case "java.util.LinkedList" -> Kind.LINKED_LIST;
					case "kotlin.collections.ArrayDeque" -> Kind.KDEQUE;
					case "java.util.ArrayDeque" -> Kind.JDEQUE;
					case "java.util.LinkedHashMap" -> Kind.LINKED_MAP;
					case "java.util.HashMap" -> Kind.HASH_MAP;
					case "java.util.TreeMap" -> Kind.TREE_MAP;
					case "java.util.HashSet" -> Kind.HASH_SET;
					case "java.util.TreeSet" -> Kind.TREE_SET;
					case "java.util.PriorityQueue" -> Kind.PQ;
					case "kotlin.Pair" -> Kind.PAIR;
					case "kotlin.Triple" -> Kind.TRIPLE;
					case "java.lang.StringBuilder", "java.lang.StringBuffer" -> Kind.BUILDER;
					case "kotlin.ranges.IntRange", "kotlin.ranges.LongRange", "kotlin.ranges.CharRange", "kotlin.ranges.IntProgression" -> Kind.RANGE;
					default -> null;
				};
				if (k != null) return k;
				if (c.name().startsWith("kotlin.jvm.internal.Ref$")) return Kind.REF;
				if (c.name().equals("kotlin.jvm.internal.Lambda")) return Kind.SKIP;
			}
		}
		return Kind.OTHER;
	}

	Value field(ObjectReference o, String name) {
		Field f = o.referenceType().fieldByName(name);
		return f == null ? null : o.getValue(f);
	}

	List<Value> fields(ObjectReference o, String... names) {
		ReferenceType t = o.referenceType();
		List<Field> fs = new ArrayList<>();
		for (String n : names) fs.add(t.fieldByName(n));
		List<Field> present = new ArrayList<>();
		for (Field f : fs) if (f != null) present.add(f);
		Map<Field, Value> got = present.isEmpty() ? Map.of() : o.getValues(present);
		List<Value> out = new ArrayList<>();
		for (Field f : fs) out.add(f == null ? null : got.get(f));
		return out;
	}

	static int intOf(Value v) {
		return v instanceof PrimitiveValue p ? p.intValue() : 0;
	}

	/** Encodes a value; null means "don't show it" (functions, comparators). */
	String enc(Value v, Map<String, String> heap) {
		if (v == null) return scalar("null");
		if (v instanceof PrimitiveValue) return prim(v);
		if (v instanceof StringReference s) return immutable.computeIfAbsent(s.uniqueID(), (k) -> scalar(Json.quote(s.value())));
		ObjectReference o = (ObjectReference) v;
		if (o instanceof ArrayReference arr) {
			String k = oid(arr);
			if (heap.containsKey(k)) return ref(k);
			heap.put(k, null);
			int len = arr.length();
			heap.put(k, listNode("list", len == 0 ? List.of() : arr.getValues(0, Math.min(len, MAX_ITEMS)), len, heap));
			return ref(k);
		}
		Kind kind = kind(o.referenceType());
		switch (kind) {
			case SKIP:
				return null;
			case BOX: {
				String cached = immutable.get(o.uniqueID());
				if (cached != null) return cached;
				String e = prim(field(o, "value"));
				immutable.put(o.uniqueID(), e);
				return e;
			}
			case REF:
				return enc(field(o, "element"), heap);
			case BUILDER:
				return scalar(Json.quote(builderText(o)));
			default:
				break;
		}
		String k = oid(o);
		if (heap.containsKey(k)) return ref(k);
		heap.put(k, null); // register first so cycles end
		heap.put(k, node(o, kind, heap));
		return ref(k);
	}

	static String ref(String k) {
		return "{\"ref\":\"" + k + "\"}";
	}

	String listNode(String type, List<Value> items, int size, Map<String, String> heap) {
		StringBuilder b = new StringBuilder("{\"type\":\"").append(type).append("\",\"items\":[");
		int n = Math.min(items.size(), MAX_ITEMS);
		for (int i = 0; i < n; i++) {
			if (i > 0) b.append(',');
			String e = enc(items.get(i), heap);
			b.append(e == null ? scalar("null") : e);
		}
		return b.append("],\"size\":").append(size).append('}').toString();
	}

	String dictNode(List<Value[]> entries, int size, Map<String, String> heap) {
		StringBuilder b = new StringBuilder("{\"type\":\"dict\",\"entries\":[");
		for (int i = 0; i < entries.size() && i < MAX_ITEMS; i++) {
			if (i > 0) b.append(',');
			String a = enc(entries.get(i)[0], heap), c = enc(entries.get(i)[1], heap);
			b.append('[').append(a == null ? scalar("null") : a).append(',').append(c == null ? scalar("null") : c).append(']');
		}
		return b.append("],\"size\":").append(size).append('}').toString();
	}

	List<Value> arrayItems(Value arr, int from, int count) {
		if (!(arr instanceof ArrayReference a) || count <= 0) return List.of();
		return a.getValues(from, Math.min(count, a.length() - from));
	}

	String node(ObjectReference o, Kind kind, Map<String, String> heap) {
		switch (kind) {
			case ARRAY_LIST: {
				List<Value> f = fields(o, "elementData", "size");
				int size = intOf(f.get(1));
				return listNode("list", arrayItems(f.get(0), 0, Math.min(size, MAX_ITEMS)), size, heap);
			}
			case VECTOR: {
				List<Value> f = fields(o, "elementData", "elementCount");
				int size = intOf(f.get(1));
				return listNode("list", arrayItems(f.get(0), 0, Math.min(size, MAX_ITEMS)), size, heap);
			}
			case AS_LIST: {
				ArrayReference a = (ArrayReference) field(o, "a");
				return listNode("list", arrayItems(a, 0, Math.min(a.length(), MAX_ITEMS)), a.length(), heap);
			}
			case SINGLETON_LIST:
				return listNode("list", List.of(nn(field(o, "element"))), 1, heap);
			case SINGLETON_SET:
				return listNode("set", List.of(nn(field(o, "element"))), 1, heap);
			case SINGLETON_MAP: {
				List<Value> f = fields(o, "k", "v");
				return dictNode(List.<Value[]>of(new Value[] {f.get(0), f.get(1)}), 1, heap);
			}
			case EMPTY_LIST:
				return listNode("list", List.of(), 0, heap);
			case EMPTY_SET:
				return listNode("set", List.of(), 0, heap);
			case EMPTY_MAP:
				return dictNode(List.of(), 0, heap);
			case LINKED_LIST: {
				List<Value> items = new ArrayList<>();
				List<Value> f = fields(o, "first", "size");
				Value cur = f.get(0);
				while (cur instanceof ObjectReference n && items.size() < MAX_ITEMS) {
					List<Value> nf = fields(n, "item", "next");
					items.add(nf.get(0));
					cur = nf.get(1);
				}
				return listNode("deque", items, intOf(f.get(1)), heap);
			}
			case KDEQUE: {
				List<Value> f = fields(o, "elementData", "head", "size");
				return listNode("deque", ring(f.get(0), intOf(f.get(1)), intOf(f.get(2))), intOf(f.get(2)), heap);
			}
			case JDEQUE: {
				List<Value> f = fields(o, "elements", "head", "tail");
				ArrayReference a = (ArrayReference) f.get(0);
				int head = intOf(f.get(1)), tail = intOf(f.get(2)), cap = a.length();
				int size = ((tail - head) % cap + cap) % cap;
				return listNode("deque", ring(a, head, size), size, heap);
			}
			case PQ: {
				List<Value> f = fields(o, "queue", "size");
				int size = intOf(f.get(1));
				return listNode("list", arrayItems(f.get(0), 0, Math.min(size, MAX_ITEMS)), size, heap);
			}
			case HASH_MAP:
			case LINKED_MAP: {
				List<Value[]> entries = mapEntries(o, kind == Kind.LINKED_MAP);
				return dictNode(entries, intOf(field(o, "size")), heap);
			}
			case TREE_MAP: {
				List<Value[]> entries = treeEntries(o);
				return dictNode(entries, intOf(field(o, "size")), heap);
			}
			case HASH_SET: {
				ObjectReference m = (ObjectReference) field(o, "map");
				List<Value[]> entries = mapEntries(m, kind(m.referenceType()) == Kind.LINKED_MAP);
				return setNode(entries, intOf(field(m, "size")), heap);
			}
			case TREE_SET: {
				ObjectReference m = (ObjectReference) field(o, "m");
				if (kind(m.referenceType()) != Kind.TREE_MAP) return other(o);
				return setNode(treeEntries(m), intOf(field(m, "size")), heap);
			}
			case PAIR:
				return listNode("tuple", fields(o, "first", "second"), 2, heap);
			case TRIPLE:
				return listNode("tuple", fields(o, "first", "second", "third"), 3, heap);
			case RANGE: {
				List<Value> f = fields(o, "first", "last");
				return "{\"type\":\"range\",\"repr\":" + Json.quote(text(f.get(0)) + ".." + text(f.get(1))) + "}";
			}
			case OBJECT: {
				StringBuilder b = new StringBuilder("{\"type\":").append(Json.quote(simple(o.referenceType().name()))).append(",\"fields\":{");
				List<Field> fs = new ArrayList<>();
				for (Field f : o.referenceType().allFields()) {
					if (f.isStatic() || f.name().indexOf('$') >= 0) continue;
					fs.add(f);
				}
				Map<Field, Value> vals = fs.isEmpty() ? Map.of() : o.getValues(fs);
				boolean first = true;
				for (Field f : fs) {
					String e = enc(vals.get(f), heap);
					if (e == null) continue;
					if (!first) b.append(',');
					first = false;
					b.append(Json.quote(f.name())).append(':').append(e);
				}
				return b.append("}}").toString();
			}
			default:
				return other(o);
		}
	}

	static Value nn(Value v) {
		return v;
	}

	String setNode(List<Value[]> entries, int size, Map<String, String> heap) {
		List<Value> keys = new ArrayList<>();
		for (Value[] e : entries) keys.add(e[0]);
		return listNode("set", keys, size, heap);
	}

	List<Value> ring(Value arr, int head, int size) {
		if (!(arr instanceof ArrayReference a) || size <= 0) return List.of();
		int cap = a.length();
		List<Value> all = a.getValues();
		List<Value> out = new ArrayList<>();
		for (int i = 0; i < size && i < MAX_ITEMS; i++) out.add(all.get((head + i) % cap));
		return out;
	}

	List<Value[]> mapEntries(ObjectReference m, boolean linked) {
		List<Value[]> out = new ArrayList<>();
		if (linked) {
			Value cur = field(m, "head");
			while (cur instanceof ObjectReference n && out.size() < MAX_ITEMS) {
				List<Value> f = fields(n, "key", "value", "after");
				out.add(new Value[] {f.get(0), f.get(1)});
				cur = f.get(2);
			}
			return out;
		}
		Value table = field(m, "table");
		if (!(table instanceof ArrayReference t)) return out;
		for (Value b : t.getValues()) {
			Value cur = b;
			while (cur instanceof ObjectReference n && out.size() < MAX_ITEMS) {
				List<Value> f = fields(n, "key", "value", "next");
				out.add(new Value[] {f.get(0), f.get(1)});
				cur = f.get(2);
			}
			if (out.size() >= MAX_ITEMS) break;
		}
		return out;
	}

	List<Value[]> treeEntries(ObjectReference m) {
		List<Value[]> out = new ArrayList<>();
		Deque<ObjectReference> stack = new ArrayDeque<>();
		Value cur = field(m, "root");
		while ((cur instanceof ObjectReference || !stack.isEmpty()) && out.size() < MAX_ITEMS) {
			while (cur instanceof ObjectReference n) {
				stack.push(n);
				cur = field(n, "left");
			}
			ObjectReference n = stack.pop();
			List<Value> f = fields(n, "key", "value", "right");
			out.add(new Value[] {f.get(0), f.get(1)});
			cur = f.get(2);
		}
		return out;
	}

	String builderText(ObjectReference o) {
		List<Value> f = fields(o, "value", "count", "coder");
		int count = intOf(f.get(1));
		int coder = intOf(f.get(2));
		if (!(f.get(0) instanceof ArrayReference a)) return "";
		int bytes = coder == 0 ? count : count * 2;
		byte[] b = new byte[bytes];
		if (bytes > 0) {
			List<Value> vals = a.getValues(0, bytes);
			for (int i = 0; i < bytes; i++) b[i] = ((ByteValue) vals.get(i)).value();
		}
		if (coder == 0) return new String(b, StandardCharsets.ISO_8859_1);
		// UTF16 in the platform's byte order; HotSpot on x86/ARM is little-endian
		return new String(b, StandardCharsets.UTF_16LE);
	}

	String text(Value v) {
		if (v instanceof PrimitiveValue p) return p instanceof CharValue c ? String.valueOf(c.value()) : String.valueOf(p.longValue());
		return String.valueOf(v);
	}

	static String simple(String name) {
		String s = name.substring(name.lastIndexOf('.') + 1);
		return s.substring(s.lastIndexOf('$') + 1);
	}

	String other(ObjectReference o) {
		String n = simple(o.referenceType().name());
		return "{\"type\":" + Json.quote(n) + ",\"repr\":" + Json.quote("<" + n + " object>") + "}";
	}
}
