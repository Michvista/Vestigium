// The NestJS API. Every call can fail (offline, no server): callers fall back to the device.
import type { Snapshot } from './snapshot';

const BASE = '/api';

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
	const res = await fetch(`${BASE}${path}`, {
		...init,
		headers: { 'content-type': 'application/json', ...(init.headers ?? {}) }
	});
	if (!res.ok) {
		let msg = `${res.status} ${res.statusText}`;
		try {
			const body = await res.json();
			msg = body.message ? String(body.message) : msg;
		} catch {
			/* not json */
		}
		throw new Error(msg);
	}
	return res.status === 204 ? (undefined as T) : res.json();
}

export interface ExampleSummary {
	slug: string;
	title: string;
	topic: string;
}

export interface ExampleFull extends ExampleSummary {
	code: string;
	inputs: Record<string, string>;
	steps: Snapshot['steps'];
}

export const api = {
	health: () => call<{ status: string }>('/health'),
	examples: () => call<ExampleSummary[]>('/examples'),
	example: (slug: string) => call<ExampleFull>(`/examples/${encodeURIComponent(slug)}`),
	createSolution: (s: Snapshot) => call<{ solution: { id: string }; editToken: string }>('/solutions', { method: 'POST', body: JSON.stringify(s) }),
	updateSolution: (id: string, token: string, s: Snapshot) =>
		call<{ id: string }>(`/solutions/${id}`, { method: 'PUT', body: JSON.stringify(s), headers: { 'x-edit-token': token } }),
	solution: (id: string) => call<Snapshot & { id: string }>(`/solutions/${id}`),
	share: (s: Snapshot) => call<{ slug: string }>('/shares', { method: 'POST', body: JSON.stringify(s) }),
	openShare: (slug: string) => call<{ slug: string; snapshot: Snapshot }>(`/shares/${encodeURIComponent(slug)}`)
};
