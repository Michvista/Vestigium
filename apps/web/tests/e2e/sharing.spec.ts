import { expect, test } from '@playwright/test';
import { setCode, waitReady } from './helpers';

test('a shared link opens the same solution on another device', async ({ page, browser }) => {
	await page.goto('/');
	await waitReady(page);
	await setCode(page, 'total = 0\nfor n in [1, 2, 3]:\n    total += n\nprint(total)\n');
	await page.getByLabel('Solution title').fill('Running total');
	await page.getByPlaceholder(/Add a step/).fill('Add every number to the total');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	// a new step starts in linking mode
	await page.locator('.cm-lineNumbers .cm-gutterElement', { hasText: /^3$/ }).click();
	await page.getByRole('button', { name: 'Done linking' }).click();
	await expect(page.getByRole('button', { name: 'Lines 3' })).toBeVisible();
	await page.getByRole('button', { name: 'Share' }).click();
	const link = await page.getByLabel('Share link').inputValue();
	expect(link).toMatch(/\/s\/[2-9a-zA-Z]{10}$/);

	// another device: a fresh browser context with empty storage
	const other = await browser.newContext();
	const p2 = await other.newPage();
	await p2.goto(link);
	await expect(p2.locator('.cm-content')).toContainText('total += n', { timeout: 60_000 });
	await expect(p2.getByLabel('Solution title')).toHaveValue('Running total');
	await expect(p2.locator('.plain textarea').first()).toHaveValue('Add every number to the total');
	await expect(p2.locator('.plain li').first()).toContainText('Lines 3');
	await expect(p2.locator('.term pre')).toContainText('6', { timeout: 60_000 });
	await other.close();
});

test('save keeps the solution on the device and on the server', async ({ page }) => {
	await page.goto('/e/two-sum');
	await waitReady(page);
	const save = page.waitForResponse((r) => r.url().endsWith('/api/solutions') && r.request().method() === 'POST');
	await page.getByRole('button', { name: 'Save' }).click();
	expect((await save).status()).toBe(201);
	await expect(page.getByRole('status')).toContainText('on this device and on the server');
	await page.getByRole('button', { name: /Open/ }).click();
	await expect(page.getByRole('menu')).toContainText('Saved on this device');
	await expect(page.getByRole('menu')).toContainText('Two sum');
});

test('the Show as choice is saved with the solution', async ({ page }) => {
	await page.goto('/e/merge-intervals');
	const panel = page.locator('section.panel', { has: page.locator('.name', { hasText: /^intervals$/ }) });
	await expect(panel).toBeVisible({ timeout: 60_000 });
	await panel.locator('select').selectOption('intervals');
	await expect(panel.locator('.kind')).toHaveText('Intervals on a number line');
	await page.getByRole('button', { name: 'Share' }).click();
	const link = await page.getByLabel('Share link').inputValue();
	await page.goto(link);
	const again = page.locator('section.panel', { has: page.locator('.name', { hasText: /^intervals$/ }) });
	await expect(again.locator('.kind')).toHaveText('Intervals on a number line', { timeout: 60_000 });
});
