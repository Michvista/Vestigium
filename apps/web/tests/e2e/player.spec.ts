import { expect, test } from '@playwright/test';
import { input, pause, ranLine, seek, sentence, setCode, waitReady } from './helpers';

test.beforeEach(async ({ page }) => {
	await page.goto('/');
	await page.evaluate(() => indexedDB.deleteDatabase('vestigium'));
});

test('binary search shows left, mid and right moving under the array', async ({ page }) => {
	await page.goto('/e/binary-search');
	const panel = page.locator('section.panel', { has: page.locator('.name', { hasText: /^nums$/ }) });
	await expect(panel).toBeVisible({ timeout: 60_000 });
	// With LeetCode's target 9 the first guess is too small and the second is right, so
	// `right` never moves; target 5 makes all three pointers move.
	await expect(page.locator('.count')).toHaveText(/\/\d+$/);
	const first = await page.locator('.count').innerText();
	await input(page, 'target').fill('5');
	await input(page, 'target').press('Enter');
	await expect(page.locator('.count')).not.toHaveText(first.split('/')[1] ? new RegExp(`/${first.split('/')[1]}$`) : /^$/, { timeout: 30_000 });
	await pause(page);
	const seen = new Map<string, Set<string>>();
	const total = Number((await page.locator('.count').innerText()).split('/')[1]);
	for (let i = 0; i < total; i++) {
		await seek(page, i);
		for (const p of await panel.locator('g.pointer').all()) {
			const name = (await p.locator('text').textContent())!.trim();
			const where = (await p.getAttribute('style')) ?? '';
			(seen.get(name) ?? seen.set(name, new Set()).get(name)!).add(where);
		}
	}
	for (const name of ['left', 'mid', 'right']) {
		expect(seen.get(name)?.size, `${name} should move`).toBeGreaterThan(1);
	}
	await seek(page, total - 1);
	await expect(page.locator('.term pre')).toContainText('3');
});

test('pause anywhere and the picture matches the highlighted line', async ({ page }) => {
	await page.goto('/');
	await waitReady(page);
	await setCode(page, 'nums = [3, 1, 2]\nnums[0] = 9\nx = 1\n');
	await page.getByRole('button', { name: /^Run/ }).click();
	await pause(page);
	await expect(page.locator('.count')).toContainText('/');
	// find the step whose ran is line 2
	const total = Number((await page.locator('.count').innerText()).split('/')[1]);
	let found = false;
	for (let i = 0; i < total; i++) {
		await seek(page, i);
		if ((await ranLine(page)) === 'line 2') {
			found = true;
			await expect(page.locator('.cm-ran')).toContainText('nums[0] = 9');
			const cells = page.locator('section.panel', { has: page.locator('.name', { hasText: /^nums$/ }) }).locator('g.box text.value');
			await expect(cells.first()).toHaveText('9');
			await expect(sentence(page)).toContainText(/position 0 of nums changed from 3 to 9/i);
			break;
		}
	}
	expect(found).toBe(true);
});

test('step back ten times and the state is exactly what it was', async ({ page }) => {
	await page.goto('/e/bubble-sort');
	await expect(page.locator('section.panel').first()).toBeVisible({ timeout: 60_000 });
	await pause(page);
	await seek(page, 30);
	const snap = async () => ({
		picture: await page.locator('.panels').innerHTML(),
		line: await page.locator('.changed').innerText(),
		term: await page.locator('.term pre').innerText()
	});
	await page.waitForTimeout(600);
	const before = await snap();
	await page.locator('body').click({ position: { x: 5, y: 890 } });
	for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight');
	for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowLeft');
	await page.waitForTimeout(600);
	expect(await snap()).toEqual(before);
});

test('while True ends with step_limit and still plays the steps it recorded', async ({ page }) => {
	await page.goto('/');
	await waitReady(page);
	await setCode(page, 'i = 0\nwhile True:\n    i += 1\n');
	await page.getByRole('button', { name: /^Run/ }).click();
	await pause(page);
	await expect(page.locator('.count')).toHaveText(/\/2000$/);
	await seek(page, 1999);
	await expect(page.locator('.term pre')).toContainText('step limit');
});

test('an endless loop with a bare except is killed and the next run works', async ({ page }) => {
	await page.goto('/');
	await waitReady(page);
	// The step limit is raised inside the try, the bare except swallows it, and the outer loop
	// then runs forever without tracing: only the 10-second kill can stop it.
	await setCode(page, 'while True:\n    try:\n        while True:\n            pass\n    except:\n        pass\n');
	const started = Date.now();
	await page.getByRole('button', { name: /^Run/ }).click();
	await expect(sentence(page)).toContainText('more than 10 seconds', { timeout: 40_000 });
	expect(Date.now() - started).toBeGreaterThan(9_000);
	await waitReady(page);
	await setCode(page, 'print(6 * 7)\n');
	await page.getByRole('button', { name: /^Run/ }).click();
	await expect(page.locator('.term pre')).toContainText('42', { timeout: 30_000 });
});

test('x=[1] then x[5] marks line 2 and shows the IndexError', async ({ page }) => {
	await page.goto('/');
	await waitReady(page);
	await setCode(page, 'x=[1]\nx[5]\n');
	await page.getByRole('button', { name: /^Run/ }).click();
	await expect(page.locator('.cm-err')).toContainText('x[5]', { timeout: 30_000 });
	await expect(page.locator('.term pre')).toContainText('IndexError');
});

test('syntax errors are shown on their line', async ({ page }) => {
	await page.goto('/');
	await waitReady(page);
	await setCode(page, 'x = 1\ny = (\n');
	await page.getByRole('button', { name: /^Run/ }).click();
	await expect(sentence(page)).toContainText('Line 2 has a syntax error');
	await expect(page.locator('.cm-err')).toContainText('y = (');
});

test('invert binary tree: nodes swap sides smoothly', async ({ page }) => {
	await page.goto('/e/invert-tree');
	const tree = page.locator('section.panel', { has: page.locator('.name', { hasText: 'TreeNode nodes' }) });
	await expect(tree).toBeVisible({ timeout: 60_000 });
	await pause(page);
	await seek(page, 6);
	const x = async (label: string) => (await tree.locator('g.box', { has: page.locator(`text:text-is("${label}")`) }).getAttribute('style'))!;
	const before = await x('7');
	const total = Number((await page.locator('.count').innerText()).split('/')[1]);
	await seek(page, total - 1);
	const g = tree.locator('g.box', { has: page.locator('text:text-is("7")') });
	// a transition on transform, not a redraw
	expect(await g.evaluate((el) => getComputedStyle(el).transitionProperty)).toContain('transform');
	expect(await x('7')).not.toBe(before);
});

test('plain English steps light up with their linked code lines', async ({ page }) => {
	await page.goto('/e/two-sum');
	await expect(page.locator('section.panel').first()).toBeVisible({ timeout: 60_000 });
	await pause(page);
	const total = Number((await page.locator('.count').innerText()).split('/')[1]);
	let lit = false;
	for (let i = 0; i < total && !lit; i++) {
		await seek(page, i);
		if ((await ranLine(page)) === 'line 8') {
			await expect(page.locator('.plain li.lit textarea')).toHaveValue(/Otherwise remember where this number was/);
			lit = true;
		}
	}
	expect(lit).toBe(true);
});

test('the finale shows a filmstrip and types the answer into the terminal', async ({ page }) => {
	await page.goto('/e/kth-largest');
	await expect(page.locator('section.panel').first()).toBeVisible({ timeout: 60_000 });
	await page.selectOption('select[aria-label=Speed]', '4');
	await expect(page.locator('.finale')).toBeVisible({ timeout: 60_000 });
	const frames = page.locator('.finale li');
	expect(await frames.count()).toBeGreaterThan(3);
	expect(await frames.count()).toBeLessThanOrEqual(24);
	await expect(page.locator('.term pre')).toContainText('5');
	await frames.nth(1).locator('button').click();
	await expect(page.locator('.finale')).toBeHidden();
});
