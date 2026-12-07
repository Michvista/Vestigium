import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run the production build, served by the NestJS API, against Postgres.
const PORT = 4310;

export default defineConfig({
	testDir: 'tests/e2e',
	timeout: 90_000,
	expect: { timeout: 20_000 },
	fullyParallel: false,
	workers: 1,
	use: {
		baseURL: `http://localhost:${PORT}`,
		trace: 'off',
		// Use a preinstalled Chromium when one is provided (CI images, sandboxes).
		launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}
	},
	projects: [
		{ name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } }, testIgnore: /phone\.spec\.ts/ },
		{ name: 'phone', use: { ...devices['Pixel 7'] }, testMatch: /phone\.spec\.ts/ }
	],
	webServer: {
		command: 'node ../api/dist/main.js',
		port: PORT,
		reuseExistingServer: false,
		timeout: 60_000,
		env: {
			PORT: String(PORT),
			NODE_ENV: 'production',
			WEB_DIST: 'build',
			DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://vestigium:vestigium@localhost:5432/vestigium_test',
			WEB_ORIGIN: `http://localhost:${PORT}`
		}
	}
});
