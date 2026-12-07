// Examples come from the API (seeded into Postgres). The same files are bundled as a fallback,
// so the examples still open when the site is served without the API.
import { api, type ExampleFull, type ExampleSummary } from './api';
import manifest from '../../../../../packages/examples/examples.json';

const files = import.meta.glob('../../../../../packages/examples/py/*.py', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

type M = { slug: string; title: string; topic: string; file: string; inputs: Record<string, string>; steps: ExampleFull['steps'] };

function bundled(slug: string): ExampleFull | undefined {
	const m = (manifest as unknown as M[]).find((x) => x.slug === slug);
	if (!m) return undefined;
	const code = Object.entries(files).find(([p]) => p.endsWith(`/${m.file}`))?.[1] ?? '';
	return { slug: m.slug, title: m.title, topic: m.topic, code, inputs: m.inputs, steps: m.steps };
}

/** Embedded (VS Code) there is no API: use the bundled copies straight away. */
let offline = false;
export const useBundledExamples = () => (offline = true);

export async function listExamples(): Promise<ExampleSummary[]> {
	try {
		if (offline) throw new Error('offline');
		return await api.examples();
	} catch {
		return (manifest as unknown as M[]).map(({ slug, title, topic }) => ({ slug, title, topic }));
	}
}

export async function loadExample(slug: string): Promise<ExampleFull | undefined> {
	try {
		if (offline) throw new Error('offline');
		return await api.example(slug);
	} catch {
		return bundled(slug);
	}
}
