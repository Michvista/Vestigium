// Fallback sharing with no server: the snapshot, compressed, after the # in the URL.
import type { Snapshot } from './snapshot';

const toB64url = (bytes: Uint8Array) => {
	let s = '';
	for (const b of bytes) s += String.fromCharCode(b);
	return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const fromB64url = (s: string) => {
	const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
	return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
	const out = new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream));
	return new Uint8Array(await out.arrayBuffer());
}

export async function packHash(s: Snapshot): Promise<string> {
	const raw = new TextEncoder().encode(JSON.stringify(s));
	return `z=${toB64url(await pipe(raw, new CompressionStream('deflate-raw')))}`;
}

export async function unpackHash(hash: string): Promise<Snapshot | null> {
	const m = /^#?z=([\w-]+)$/.exec(hash);
	if (!m) return null;
	try {
		const raw = await pipe(fromB64url(m[1]), new DecompressionStream('deflate-raw'));
		return JSON.parse(new TextDecoder().decode(raw));
	} catch {
		return null;
	}
}
