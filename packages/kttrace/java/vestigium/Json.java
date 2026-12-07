package vestigium;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** A small JSON reader and writer: numbers become Long or Double, objects LinkedHashMap. */
public final class Json {
	private final String s;
	private int i;

	private Json(String s) {
		this.s = s;
	}

	public static Object parse(String text) {
		Json p = new Json(text);
		p.ws();
		Object v = p.value();
		p.ws();
		if (p.i != p.s.length()) throw p.error("unexpected text after the value");
		return v;
	}

	private IllegalArgumentException error(String msg) {
		return new IllegalArgumentException(msg + " at character " + (i + 1));
	}

	private void ws() {
		while (i < s.length() && Character.isWhitespace(s.charAt(i))) i++;
	}

	private Object value() {
		if (i >= s.length()) throw error("unexpected end of input");
		char c = s.charAt(i);
		if (c == '[') {
			i++;
			List<Object> out = new ArrayList<>();
			ws();
			if (peek(']')) return out;
			for (;;) {
				ws();
				out.add(value());
				ws();
				if (peek(']')) return out;
				expect(',');
			}
		}
		if (c == '{') {
			i++;
			Map<String, Object> out = new LinkedHashMap<>();
			ws();
			if (peek('}')) return out;
			for (;;) {
				ws();
				if (i >= s.length() || s.charAt(i) != '"') throw error("expected a quoted key");
				String k = string();
				ws();
				expect(':');
				ws();
				out.put(k, value());
				ws();
				if (peek('}')) return out;
				expect(',');
			}
		}
		if (c == '"') return string();
		if (s.startsWith("true", i)) {
			i += 4;
			return Boolean.TRUE;
		}
		if (s.startsWith("false", i)) {
			i += 5;
			return Boolean.FALSE;
		}
		if (s.startsWith("null", i)) {
			i += 4;
			return null;
		}
		int start = i;
		if (c == '-' || c == '+') i++;
		while (i < s.length() && "0123456789.eE+-".indexOf(s.charAt(i)) >= 0) i++;
		String num = s.substring(start, i);
		if (num.isEmpty() || num.equals("-")) throw error("unexpected '" + c + "'");
		try {
			if (num.matches("[+-]?\\d+")) return Long.parseLong(num);
			return Double.parseDouble(num);
		} catch (NumberFormatException e) {
			throw error("bad number " + num);
		}
	}

	private boolean peek(char c) {
		if (i < s.length() && s.charAt(i) == c) {
			i++;
			return true;
		}
		return false;
	}

	private void expect(char c) {
		if (!peek(c)) throw error("expected '" + c + "'");
	}

	private String string() {
		i++; // opening quote
		StringBuilder b = new StringBuilder();
		while (i < s.length()) {
			char c = s.charAt(i++);
			if (c == '"') return b.toString();
			if (c == '\\') {
				if (i >= s.length()) break;
				char e = s.charAt(i++);
				switch (e) {
					case 'n' -> b.append('\n');
					case 't' -> b.append('\t');
					case 'r' -> b.append('\r');
					case 'b' -> b.append('\b');
					case 'f' -> b.append('\f');
					case 'u' -> {
						b.append((char) Integer.parseInt(s.substring(i, i + 4), 16));
						i += 4;
					}
					default -> b.append(e);
				}
			} else b.append(c);
		}
		throw error("unterminated string");
	}

	// ------------------------------------------------------------------ writing

	public static String quote(String v) {
		StringBuilder b = new StringBuilder(v.length() + 2).append('"');
		for (int k = 0; k < v.length(); k++) {
			char c = v.charAt(k);
			switch (c) {
				case '"' -> b.append("\\\"");
				case '\\' -> b.append("\\\\");
				case '\n' -> b.append("\\n");
				case '\r' -> b.append("\\r");
				case '\t' -> b.append("\\t");
				default -> {
					if (c < 0x20) b.append(String.format("\\u%04x", (int) c));
					else b.append(c);
				}
			}
		}
		return b.append('"').toString();
	}

	/** Writes null, Boolean, Number, String, Map and List (nested). */
	public static void write(StringBuilder b, Object v) {
		if (v == null) b.append("null");
		else if (v instanceof String str) b.append(quote(str));
		else if (v instanceof Boolean || v instanceof Integer || v instanceof Long) b.append(v);
		else if (v instanceof Number n) b.append(n);
		else if (v instanceof Map<?, ?> m) {
			b.append('{');
			boolean first = true;
			for (Map.Entry<?, ?> e : m.entrySet()) {
				if (!first) b.append(',');
				first = false;
				b.append(quote(String.valueOf(e.getKey()))).append(':');
				write(b, e.getValue());
			}
			b.append('}');
		} else if (v instanceof List<?> l) {
			b.append('[');
			for (int k = 0; k < l.size(); k++) {
				if (k > 0) b.append(',');
				write(b, l.get(k));
			}
			b.append(']');
		} else b.append(quote(String.valueOf(v)));
	}

	public static String write(Object v) {
		StringBuilder b = new StringBuilder();
		write(b, v);
		return b.toString();
	}
}
