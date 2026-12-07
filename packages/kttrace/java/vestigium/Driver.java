package vestigium;

import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.lang.reflect.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;

/**
 * Runs inside the traced JVM. Reads the request, builds LeetCode-style arguments, calls the
 * solution and prints the answer as LeetCode JSON. The tracer reads OUT, ERROR and INPUT_PARAM
 * when done() is reached.
 */
public final class Driver {
	/** Everything the solution prints, read by the tracer at every step. */
	public static final Cap OUT = new Cap();
	public static String ERROR = null;
	public static String INPUT_PARAM = null;

	public static final class Cap extends ByteArrayOutputStream {
		Cap() {
			super(256);
		}
	}

	/** The tracer has a breakpoint here. */
	public static void done() {}

	public static void main(String[] argv) throws Exception {
		System.setOut(new PrintStream(OUT, true, StandardCharsets.UTF_8));
		@SuppressWarnings("unchecked")
		Map<String, Object> req = (Map<String, Object>) Json.parse(Files.readString(Path.of(argv[0])));
		try {
			run(req);
		} catch (InputError e) {
			INPUT_PARAM = e.param;
			ERROR = e.getMessage();
		} catch (InvocationTargetException e) {
			ERROR = describe(e.getCause());
		} catch (Throwable e) {
			ERROR = describe(e);
		}
		System.out.flush();
		done();
	}

	static String describe(Throwable t) {
		if (t instanceof StackOverflowError) return "StackOverflowError: too much recursion";
		String m = t.getMessage();
		return m == null || m.isEmpty() ? t.getClass().getSimpleName() : t.getClass().getSimpleName() + ": " + m;
	}

	static final class InputError extends RuntimeException {
		final String param;

		InputError(String param, String msg) {
			super(msg);
			this.param = param;
		}
	}

	@SuppressWarnings("unchecked")
	static void run(Map<String, Object> req) throws Exception {
		String mode = (String) req.get("mode");
		ClassLoader cl = Driver.class.getClassLoader();
		if ("script".equals(mode)) {
			Class<?> facade = Class.forName((String) req.get("facade"), true, cl);
			Method main = null;
			for (Method m : facade.getDeclaredMethods()) {
				if (m.getName().equals("main") && Modifier.isStatic(m.getModifiers()) && (main == null || m.getParameterCount() == 0)) main = m;
			}
			if (main == null) return; // top-level code only: nothing to call
			main.setAccessible(true);
			if (main.getParameterCount() == 0) main.invoke(null);
			else main.invoke(null, (Object) new String[0]);
			return;
		}
		if ("solution".equals(mode)) {
			String cls = (String) req.get("className");
			String name = (String) req.get("method");
			List<String> names = (List<String>) req.get("params");
			List<String> texts = (List<String>) req.get("args");
			Class<?> c = Class.forName(cls, true, cl);
			Method m = find(c.getDeclaredMethods(), name, texts.size());
			if (m == null) throw new NoSuchMethodException(name + " with " + texts.size() + " parameters");
			m.setAccessible(true);
			Object[] args = new Object[texts.size()];
			Type[] types = m.getGenericParameterTypes();
			for (int k = 0; k < args.length; k++) args[k] = read(names.get(k), texts.get(k), types[k], cl);
			Object target = Modifier.isStatic(m.getModifiers()) ? null : newInstance(c);
			Object res = m.invoke(target, args);
			boolean nothing = m.getReturnType() == void.class || m.getReturnType().getName().equals("kotlin.Unit");
			System.out.println(Json.write(serialize(nothing && args.length > 0 ? args[0] : res, 0)));
			return;
		}
		// design: ["LRUCache","put","get"] / [[2],[1,1],[1]]
		Object ops, argl;
		try {
			ops = Json.parse(String.valueOf(req.get("operations")));
			argl = Json.parse(String.valueOf(req.get("arguments")));
		} catch (IllegalArgumentException e) {
			throw new InputError("operations", "could not read the operations: " + e.getMessage());
		}
		if (!(ops instanceof List<?> ol) || !(argl instanceof List<?> al) || ol.size() != al.size()) {
			throw new InputError("operations", "operations and arguments must be two lists of the same length");
		}
		List<Object> out = new ArrayList<>();
		Object inst = null;
		Class<?> c = null;
		for (int k = 0; k < ol.size(); k++) {
			String op = String.valueOf(ol.get(k));
			List<Object> a = al.get(k) instanceof List<?> l ? (List<Object>) l : List.of();
			if (inst == null) {
				c = Class.forName(op, true, cl);
				Constructor<?> ctor = null;
				for (Constructor<?> x : c.getDeclaredConstructors()) if (x.getParameterCount() == a.size() && !x.isSynthetic()) ctor = x;
				if (ctor == null) throw new InputError("operations", op + " has no constructor taking " + a.size() + " arguments");
				ctor.setAccessible(true);
				inst = ctor.newInstance(convertAll(ctor.getGenericParameterTypes(), a, op, cl));
				out.add(null);
			} else {
				Method m = find(c.getDeclaredMethods(), op, a.size());
				if (m == null) throw new InputError("operations", c.getSimpleName() + " has no method " + op + " taking " + a.size() + " arguments");
				m.setAccessible(true);
				Object r = m.invoke(inst, convertAll(m.getGenericParameterTypes(), a, op, cl));
				boolean nothing = m.getReturnType() == void.class || m.getReturnType().getName().equals("kotlin.Unit");
				out.add(nothing ? null : serialize(r, 0));
			}
		}
		System.out.println(Json.write(out));
	}

	static Method find(Method[] ms, String name, int n) {
		for (Method m : ms) if (m.getName().equals(name) && m.getParameterCount() == n && !m.isSynthetic() && !m.isBridge()) return m;
		return null;
	}

	static Object newInstance(Class<?> c) throws Exception {
		Constructor<?> k = c.getDeclaredConstructor();
		k.setAccessible(true);
		return k.newInstance();
	}

	static Object[] convertAll(Type[] types, List<Object> vals, String op, ClassLoader cl) {
		Object[] out = new Object[vals.size()];
		for (int k = 0; k < out.length; k++) {
			try {
				out[k] = convert(vals.get(k), types[k], cl);
			} catch (RuntimeException e) {
				throw new InputError("operations", "could not use " + Json.write(vals.get(k)) + " for " + op + ": " + e.getMessage());
			}
		}
		return out;
	}

	static Object read(String param, String text, Type type, ClassLoader cl) {
		Object raw;
		try {
			raw = Json.parse(text == null ? "" : text.trim());
		} catch (IllegalArgumentException e) {
			throw new InputError(param, "could not read " + param + ": " + e.getMessage());
		}
		try {
			return convert(raw, type, cl);
		} catch (RuntimeException e) {
			throw new InputError(param, "could not read " + param + ": " + e.getMessage());
		}
	}

	// ------------------------------------------------------------------ JSON value -> Kotlin/Java value

	static Class<?> raw(Type t) {
		if (t instanceof Class<?> c) return c;
		if (t instanceof ParameterizedType p) return (Class<?>) p.getRawType();
		if (t instanceof GenericArrayType g) return Array.newInstance(raw(g.getGenericComponentType()), 0).getClass();
		if (t instanceof WildcardType w) return raw(w.getUpperBounds()[0]);
		return Object.class;
	}

	static Type arg(Type t, int k) {
		if (t instanceof ParameterizedType p) return p.getActualTypeArguments()[k];
		return Object.class;
	}

	static Object convert(Object v, Type t, ClassLoader cl) {
		Class<?> c = raw(t);
		String n = c.getName();
		if (n.equals("ListNode") || n.endsWith(".ListNode") || n.endsWith("$ListNode")) return list(v, c);
		if (n.equals("TreeNode") || n.endsWith(".TreeNode") || n.endsWith("$TreeNode")) return tree(v, c);
		if (v == null) {
			if (c.isPrimitive()) throw new IllegalArgumentException("null where a " + c.getSimpleName() + " is needed");
			return null;
		}
		if (c == int.class || c == Integer.class) return num(v).intValue();
		if (c == long.class || c == Long.class) return num(v).longValue();
		if (c == double.class || c == Double.class) return num(v).doubleValue();
		if (c == float.class || c == Float.class) return num(v).floatValue();
		if (c == short.class || c == Short.class) return num(v).shortValue();
		if (c == byte.class || c == Byte.class) return num(v).byteValue();
		if (c == boolean.class || c == Boolean.class) {
			if (v instanceof Boolean b) return b;
			throw new IllegalArgumentException("expected true or false, got " + Json.write(v));
		}
		if (c == char.class || c == Character.class) {
			if (v instanceof String s && s.length() == 1) return s.charAt(0);
			throw new IllegalArgumentException("expected one character in quotes, like \"a\", got " + Json.write(v));
		}
		if (c == String.class || c == CharSequence.class) {
			if (v instanceof String s) return s;
			throw new IllegalArgumentException("expected text in quotes, got " + Json.write(v));
		}
		if (c.isArray()) {
			Class<?> comp = c.getComponentType();
			Type compT = t instanceof GenericArrayType g ? g.getGenericComponentType() : comp;
			List<?> items = v instanceof String s && (comp == char.class) ? chars(s) : asList(v);
			Object arr = Array.newInstance(comp, items.size());
			for (int k = 0; k < items.size(); k++) Array.set(arr, k, convert(items.get(k), compT, cl));
			return arr;
		}
		if (Map.class.isAssignableFrom(c)) {
			if (!(v instanceof Map<?, ?> m)) throw new IllegalArgumentException("expected an object, got " + Json.write(v));
			Map<Object, Object> out = c.isInterface() || c.isAssignableFrom(LinkedHashMap.class) ? new LinkedHashMap<>() : new TreeMap<>();
			for (Map.Entry<?, ?> e : m.entrySet()) out.put(convert(e.getKey(), arg(t, 0), cl), convert(e.getValue(), arg(t, 1), cl));
			return out;
		}
		if (Set.class.isAssignableFrom(c)) {
			Set<Object> out = new LinkedHashSet<>();
			for (Object x : asList(v)) out.add(convert(x, arg(t, 0), cl));
			return out;
		}
		if (Collection.class.isAssignableFrom(c) || c == Iterable.class) {
			Collection<Object> out = c.isAssignableFrom(ArrayList.class) ? new ArrayList<>() : c == ArrayDeque.class ? new ArrayDeque<>() : new LinkedList<>();
			for (Object x : asList(v)) out.add(convert(x, arg(t, 0), cl));
			return out;
		}
		if (c == Object.class || c == Number.class) return v instanceof List<?> ? v : v;
		throw new IllegalArgumentException("cannot build a " + c.getSimpleName() + " from " + Json.write(v));
	}

	static List<?> chars(String s) {
		List<String> out = new ArrayList<>();
		for (char ch : s.toCharArray()) out.add(String.valueOf(ch));
		return out;
	}

	static List<?> asList(Object v) {
		if (v instanceof List<?> l) return l;
		throw new IllegalArgumentException("expected a list like [1,2,3], got " + Json.write(v));
	}

	static Number num(Object v) {
		if (v instanceof Number x) return x;
		throw new IllegalArgumentException("expected a number, got " + Json.write(v));
	}

	static Object node(Class<?> c, Object val) {
		try {
			for (Constructor<?> k : c.getDeclaredConstructors()) {
				if (k.getParameterCount() >= 1 && !k.isSynthetic()) {
					Object[] a = new Object[k.getParameterCount()];
					a[0] = convert(val, k.getGenericParameterTypes()[0], c.getClassLoader());
					k.setAccessible(true);
					return k.newInstance(a);
				}
			}
			throw new IllegalArgumentException(c.getSimpleName() + " needs a constructor taking its value");
		} catch (ReflectiveOperationException e) {
			throw new IllegalArgumentException("could not make a " + c.getSimpleName() + ": " + e);
		}
	}

	static void set(Object o, String field, Object v) {
		try {
			Field f = o.getClass().getDeclaredField(field);
			f.setAccessible(true);
			f.set(o, v);
		} catch (ReflectiveOperationException e) {
			throw new IllegalArgumentException(o.getClass().getSimpleName() + " has no field " + field);
		}
	}

	static Object get(Object o, String field) {
		try {
			Field f = o.getClass().getDeclaredField(field);
			f.setAccessible(true);
			return f.get(o);
		} catch (ReflectiveOperationException e) {
			return null;
		}
	}

	static Object list(Object v, Class<?> c) {
		if (v == null) return null;
		Object head = null, tail = null;
		for (Object x : asList(v)) {
			Object n = node(c, x);
			if (head == null) head = n;
			else set(tail, "next", n);
			tail = n;
		}
		return head;
	}

	static Object tree(Object v, Class<?> c) {
		List<?> vals = v == null ? List.of() : asList(v);
		if (vals.isEmpty() || vals.get(0) == null) return null;
		Object root = node(c, vals.get(0));
		ArrayDeque<Object> q = new ArrayDeque<>(List.of(root));
		int i = 1;
		while (!q.isEmpty() && i < vals.size()) {
			Object n = q.poll();
			if (i < vals.size() && vals.get(i) != null) {
				Object l = node(c, vals.get(i));
				set(n, "left", l);
				q.add(l);
			}
			i++;
			if (i < vals.size() && vals.get(i) != null) {
				Object r = node(c, vals.get(i));
				set(n, "right", r);
				q.add(r);
			}
			i++;
		}
		return root;
	}

	// ------------------------------------------------------------------ answer -> LeetCode JSON

	static Object serialize(Object v, int depth) {
		if (v == null || v instanceof Boolean || v instanceof String) return v;
		if (v instanceof Character ch) return String.valueOf(ch);
		if (v instanceof Integer || v instanceof Long || v instanceof Short || v instanceof Byte) return ((Number) v).longValue();
		if (v instanceof Double || v instanceof Float) {
			double d = ((Number) v).doubleValue();
			return Double.isFinite(d) ? d : String.valueOf(d);
		}
		if (depth > 20) return null;
		String n = v.getClass().getSimpleName();
		if (n.equals("ListNode")) {
			List<Object> out = new ArrayList<>();
			Set<Object> seen = Collections.newSetFromMap(new IdentityHashMap<>());
			while (v != null && seen.add(v) && out.size() < 1000) {
				out.add(serialize(get(v, "val"), depth + 1));
				v = get(v, "next");
			}
			return out;
		}
		if (n.equals("TreeNode")) {
			List<Object> out = new ArrayList<>();
			ArrayDeque<Optional<Object>> q = new ArrayDeque<>();
			q.add(Optional.of(v));
			while (!q.isEmpty() && out.size() < 2000) {
				Optional<Object> x = q.poll();
				if (x.isEmpty()) {
					out.add(null);
					continue;
				}
				out.add(serialize(get(x.get(), "val"), depth + 1));
				q.add(Optional.ofNullable(get(x.get(), "left")));
				q.add(Optional.ofNullable(get(x.get(), "right")));
			}
			while (!out.isEmpty() && out.get(out.size() - 1) == null) out.remove(out.size() - 1);
			return out;
		}
		if (v.getClass().isArray()) {
			List<Object> out = new ArrayList<>();
			for (int k = 0; k < Array.getLength(v); k++) out.add(serialize(Array.get(v, k), depth + 1));
			return out;
		}
		if (v instanceof Map<?, ?> m) {
			Map<String, Object> out = new LinkedHashMap<>();
			for (Map.Entry<?, ?> e : m.entrySet()) out.put(String.valueOf(e.getKey()), serialize(e.getValue(), depth + 1));
			return out;
		}
		if (v instanceof Iterable<?> it) {
			List<Object> out = new ArrayList<>();
			for (Object x : it) out.add(serialize(x, depth + 1));
			return out;
		}
		if (n.equals("Pair") || n.equals("Triple")) {
			List<Object> out = new ArrayList<>();
			for (String f : new String[] {"first", "second", "third"}) {
				try {
					v.getClass().getDeclaredField(f);
					out.add(serialize(get(v, f), depth + 1));
				} catch (NoSuchFieldException e) {
					// a Pair has no third
				}
			}
			return out;
		}
		return String.valueOf(v);
	}
}
