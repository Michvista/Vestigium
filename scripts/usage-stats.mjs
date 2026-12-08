// Prints Vestigium's anonymous usage counts (see apps/vscode/src/usage.ts). Run: npm run stats
const BASE = 'https://abacus.jasoncameron.dev/get/vestigium';
const get = async (key) => {
	try {
		const r = await fetch(`${BASE}/${key}`, { signal: AbortSignal.timeout(10000) });
		const j = await r.json();
		return typeof j.value === 'number' ? j.value : 0;
	} catch {
		return '?';
	}
};
const months = [];
const d = new Date();
for (let i = 0; i < 12; i++) months.push(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)).toISOString().slice(0, 7));

const rows = [
	['People who used the extension (installs)', 'installs'],
	['  …played Python', 'lang-python'],
	['  …played TypeScript', 'lang-typescript'],
	['  …played Kotlin', 'lang-kotlin'],
	['Landing page visitors (one per browser)', 'site-visitors'],
	['Download clicks', 'downloads']
];
for (const [label, key] of rows) console.log(`${label.padEnd(44)} ${await get(key)}`);
console.log('\nPeople using it each month:');
for (const m of months) {
	const v = await get(`active-${m}`);
	if (v) console.log(`  ${m}  ${v}`);
}
