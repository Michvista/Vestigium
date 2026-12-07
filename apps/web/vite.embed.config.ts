// Builds the Studio as a plain bundle for the VS Code extension's webview (no SvelteKit router).
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [svelte({ compilerOptions: { runes: true } })],
	base: './',
	publicDir: false,
	build: {
		outDir: fileURLToPath(new URL('../vscode/media', import.meta.url)),
		emptyOutDir: true,
		cssCodeSplit: false,
		// Fonts as files, not data: URLs, which the webview's Content-Security-Policy blocks.
		assetsInlineLimit: 0,
		sourcemap: false,
		chunkSizeWarningLimit: 2000,
		rollupOptions: {
			input: fileURLToPath(new URL('src/embed/main.ts', import.meta.url)),
			output: { entryFileNames: 'main.js', chunkFileNames: '[name]-[hash].js', assetFileNames: '[name][extname]', inlineDynamicImports: true }
		}
	}
});
