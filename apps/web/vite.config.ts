import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

const API = process.env.VESTIGIUM_API ?? 'http://localhost:3000';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// A static SPA: every route is served by 200.html and rendered in the browser.
			adapter: adapter({ fallback: '200.html' })
		})
	],
	server: {
		proxy: { '/api': { target: API, changeOrigin: true } },
		fs: { allow: ['../../packages'] }
	},
	worker: { format: 'es' },
	test: {
		include: ['tests/unit/**/*.test.ts'],
		testTimeout: 60_000,
		hookTimeout: 60_000
	}
});
