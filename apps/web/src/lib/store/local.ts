// IndexedDB: the current draft and the solutions saved on this device.
import type { Snapshot } from './snapshot';

export interface LocalSolution {
	id: string;
	snapshot: Snapshot;
	savedAt: number;
	/** Set once the solution is also saved on the server. */
	remoteId?: string;
	editToken?: string;
}

const DB = 'vestigium';
const VERSION = 1;

function open(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open(DB, VERSION);
		req.onupgradeneeded = () => {
			const db = req.result;
			if (!db.objectStoreNames.contains('solutions')) db.createObjectStore('solutions', { keyPath: 'id' });
			if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
		};
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
	const db = await open();
	return new Promise((resolve, reject) => {
		const t = db.transaction(store, mode);
		const req = fn(t.objectStore(store));
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

export const local = {
	saveDraft: (s: Snapshot) => tx('kv', 'readwrite', (st) => st.put(JSON.parse(JSON.stringify(s)), 'draft')),
	loadDraft: () => tx<Snapshot | undefined>('kv', 'readonly', (st) => st.get('draft')),
	put: (s: LocalSolution) => tx('solutions', 'readwrite', (st) => st.put(JSON.parse(JSON.stringify(s)))),
	get: (id: string) => tx<LocalSolution | undefined>('solutions', 'readonly', (st) => st.get(id)),
	all: () => tx<LocalSolution[]>('solutions', 'readonly', (st) => st.getAll()),
	remove: (id: string) => tx('solutions', 'readwrite', (st) => st.delete(id))
};
