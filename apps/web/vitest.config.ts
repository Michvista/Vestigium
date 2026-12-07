import { defineConfig } from 'vitest/config';

// Unit tests run the real Python side in Pyodide under Node; no browser needed.
export default defineConfig({
	test: {
		include: ['tests/unit/**/*.test.ts'],
		testTimeout: 60_000,
		hookTimeout: 60_000
	}
});
