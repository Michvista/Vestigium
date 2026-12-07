// A picture is a list of keyed primitives. The same key on two steps means the same thing on
// screen, so it glides from one place to the next instead of being redrawn.

export type Tone =
	| 'base'
	| 'changed'
	| 'read'
	| 'returned'
	| 'faded'
	| 'muted'
	| 'waiting'
	| 'done'
	| 'current'
	| 'hit'
	| 'miss'
	| 'error'
	| 'window'
	| 'ghost';

export interface Box {
	kind: 'box';
	key: string;
	x: number;
	y: number;
	w: number;
	h: number;
	text: string;
	sub?: string;
	tone?: Tone;
	shape?: 'rect' | 'circle' | 'pill' | 'bar';
	/** A short word in the corner, so colour is never the only signal. */
	badge?: string;
	/** Extra lines inside the box (object fields). */
	lines?: string[];
	header?: string;
	ring?: boolean;
}

export interface Arrow {
	kind: 'arrow';
	key: string;
	x1: number;
	y1: number;
	x2: number;
	y2: number;
	/** Positive bends below the straight line, negative above. */
	bend?: number;
	tone?: Tone;
	label?: string;
	dashed?: boolean;
	head?: boolean;
	thin?: boolean;
}

export interface Text {
	kind: 'text';
	key: string;
	x: number;
	y: number;
	text: string;
	tone?: Tone;
	anchor?: 'start' | 'middle' | 'end';
	size?: number;
	mono?: boolean;
	weight?: number;
}

export interface Pointer {
	kind: 'pointer';
	key: string;
	/** The point the arrow touches. */
	x: number;
	y: number;
	text: string;
	tone?: Tone;
	/** 'up': label below, arrow pointing up at (x, y). 'down': label above. */
	dir: 'up' | 'down';
	/** Stacking level when several pointers share a cell. */
	level?: number;
}

export interface Band {
	kind: 'band';
	key: string;
	x: number;
	y: number;
	w: number;
	h: number;
	tone: Tone;
	label?: string;
}

export type Item = Box | Arrow | Text | Pointer | Band;

export interface Scene {
	width: number;
	height: number;
	items: Item[];
	/** A one-line caption under the picture, e.g. "front ← → back". */
	note?: string;
	/** Which tones appear, for the legend. */
	legend?: Tone[];
}

export const emptyScene = (note = ''): Scene => ({ width: 320, height: 60, items: [], note });

export const TONE_WORD: Record<Tone, string> = {
	base: '',
	changed: 'changed',
	read: 'read',
	returned: 'returned',
	faded: 'ruled out',
	muted: '',
	waiting: 'waiting',
	done: 'done',
	current: 'here',
	hit: 'hit',
	miss: 'miss',
	error: 'error',
	window: 'window',
	ghost: 'gone'
};

/** Grow the scene to fit its items. */
export function fit(items: Item[], pad = 16, minW = 200, minH = 60): Scene {
	let w = minW;
	let h = minH;
	let minX = 0;
	let minY = 0;
	for (const it of items) {
		const [x0, y0, x1, y1] = bounds(it);
		w = Math.max(w, x1);
		h = Math.max(h, y1);
		minX = Math.min(minX, x0);
		minY = Math.min(minY, y0);
	}
	if (minX < 0 || minY < 0) {
		const dx = minX < 0 ? -minX + pad : 0;
		const dy = minY < 0 ? -minY + pad : 0;
		for (const it of items) shift(it, dx, dy);
		w += dx;
		h += dy;
	}
	return { width: Math.ceil(w + pad), height: Math.ceil(h + pad), items };
}

function bounds(it: Item): [number, number, number, number] {
	switch (it.kind) {
		case 'box':
		case 'band':
			return [it.x, it.y, it.x + it.w, it.y + it.h];
		case 'arrow': {
			const b = Math.abs(it.bend ?? 0);
			return [Math.min(it.x1, it.x2), Math.min(it.y1, it.y2) - b, Math.max(it.x1, it.x2), Math.max(it.y1, it.y2) + b];
		}
		case 'text': {
			const w = it.text.length * (it.size ?? 12) * 0.6;
			const x0 = it.anchor === 'middle' ? it.x - w / 2 : it.anchor === 'end' ? it.x - w : it.x;
			return [x0, it.y - (it.size ?? 12), x0 + w, it.y + 4];
		}
		case 'pointer': {
			const lvl = (it.level ?? 0) * 16;
			const w = it.text.length * 7 + 8;
			return it.dir === 'up' ? [it.x - w / 2, it.y, it.x + w / 2, it.y + 34 + lvl] : [it.x - w / 2, it.y - 34 - lvl, it.x + w / 2, it.y];
		}
	}
}

function shift(it: Item, dx: number, dy: number) {
	if (it.kind === 'arrow') {
		it.x1 += dx;
		it.x2 += dx;
		it.y1 += dy;
		it.y2 += dy;
	} else {
		it.x += dx;
		it.y += dy;
	}
}
