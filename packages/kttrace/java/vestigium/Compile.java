package vestigium;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.lang.reflect.Method;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Keeps the Kotlin compiler loaded between runs: the first compile takes a few seconds, the
 * next ones well under one. Reads one JSON request per line on stdin and answers one line:
 *   { "args": ["solution.kt", "-d", "out", ...] }  ->  { "ok": true|false, "messages": "..." }
 * Usage: Compile <compiler jar> [more jars...]
 */
public final class Compile {
	public static void main(String[] jars) throws Exception {
		URL[] urls = new URL[jars.length];
		for (int i = 0; i < jars.length; i++) urls[i] = new File(jars[i]).toURI().toURL();
		ClassLoader cl = new URLClassLoader(urls, ClassLoader.getPlatformClassLoader());
		Class<?> k2 = cl.loadClass("org.jetbrains.kotlin.cli.jvm.K2JVMCompiler");
		Method exec = k2.getMethod("exec", PrintStream.class, String[].class);
		PrintStream out = new PrintStream(System.out, true, StandardCharsets.UTF_8);
		System.setOut(new PrintStream(new ByteArrayOutputStream())); // the compiler must not write to our channel
		BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
		out.println("{\"ready\":true}");
		String line;
		while ((line = in.readLine()) != null) {
			if (line.isBlank()) continue;
			Map<String, Object> res = new LinkedHashMap<>();
			try {
				@SuppressWarnings("unchecked")
				Map<String, Object> req = (Map<String, Object>) Json.parse(line);
				@SuppressWarnings("unchecked")
				List<Object> args = (List<Object>) req.get("args");
				List<String> a = new ArrayList<>();
				for (Object x : args) a.add(String.valueOf(x));
				ByteArrayOutputStream msgs = new ByteArrayOutputStream();
				PrintStream ps = new PrintStream(msgs, true, StandardCharsets.UTF_8);
				Object code = exec.invoke(k2.getDeclaredConstructor().newInstance(), ps, a.toArray(new String[0]));
				res.put("ok", String.valueOf(code).equals("OK"));
				res.put("messages", msgs.toString(StandardCharsets.UTF_8));
			} catch (Throwable e) {
				Throwable c = e.getCause() != null ? e.getCause() : e;
				res.put("ok", false);
				res.put("messages", "error: the Kotlin compiler failed: " + c);
			}
			out.println(Json.write(res));
		}
	}
}
