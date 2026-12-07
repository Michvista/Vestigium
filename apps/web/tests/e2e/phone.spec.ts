import { expect, test } from '@playwright/test';

test('on a phone: picture on top, tabs below, controls at the bottom within thumb reach', async ({ page }) => {
	await page.goto('/e/two-pointers');
	await expect(page.locator('section.panel').first()).toBeVisible({ timeout: 60_000 });
	const vh = page.viewportSize()!.height;
	const picture = await page.locator('section.picture').boundingBox();
	const tabs = await page.locator('nav.tabs').boundingBox();
	const controls = await page.locator('.controls').boundingBox();
	expect(picture!.y).toBeLessThan(tabs!.y);
	expect(tabs!.y).toBeLessThan(controls!.y);
	expect(controls!.y + controls!.height).toBeGreaterThan(vh - 4);
	// buttons big enough for a thumb
	for (const name of [/Back/, /Play|Pause/, /Next/]) {
		const b = await page.getByRole('button', { name }).boundingBox();
		expect(b!.height).toBeGreaterThanOrEqual(40);
		expect(b!.y).toBeGreaterThan(vh * 0.75);
	}
	await page.getByRole('button', { name: 'Plain English' }).click();
	await expect(page.locator('section.plain')).toBeVisible();
	await expect(page.locator('section.code')).toBeHidden();
	await page.getByRole('button', { name: 'Terminal' }).click();
	await expect(page.locator('section.term')).toBeVisible();
});
