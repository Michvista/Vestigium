import { expect, type Page } from '@playwright/test';

/** Replace the editor's code (CodeMirror) with `code`. */
export async function setCode(page: Page, code: string) {
	await page.locator('.cm-content').click();
	await page.keyboard.press('ControlOrMeta+A');
	await page.keyboard.press('Delete');
	await page.locator('.cm-content').evaluate((el, text) => {
		const view = (el as unknown as { cmView?: { view: unknown } }).cmView;
		void view;
		const dt = new DataTransfer();
		dt.setData('text/plain', text);
		el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
	}, code);
}

export async function waitReady(page: Page) {
	await expect(page.getByRole('button', { name: /^Run|Run again/ })).toBeEnabled({ timeout: 60_000 });
}

export async function pause(page: Page) {
	const btn = page.getByRole('button', { name: /Pause/ });
	if (await btn.isVisible()) await btn.click();
}

export async function seek(page: Page, i: number) {
	await page.locator('input.scrub').evaluate((el, v) => {
		(el as HTMLInputElement).value = String(v);
		el.dispatchEvent(new Event('input', { bubbles: true }));
	}, i);
}

export const sentence = (page: Page) => page.locator('.changed .sentence');

/** The "line N" label of the current step, or null on a step with no finished line. */
export async function ranLine(page: Page) {
	const l = page.locator('.changed .line');
	return (await l.count()) ? (await l.textContent())!.trim() : null;
}

export const input = (page: Page, name: string) =>
	page.locator('.inputs label', { has: page.locator(`.name:text-is("${name}")`) }).locator('input');
