import type { Snapshot } from './store/snapshot';

/** Where the line arrow is, so a host editor can mirror it. */
export interface StepMark {
	ran: number | null;
	next: number | null;
	error: number | null;
}

/**
 * Something that embeds the Studio instead of the website, such as the VS Code extension.
 * The host owns the code: it pushes the file in, and keeps the extras (title, inputs,
 * plain-English steps, "Show as" choices) for each file.
 */
export interface Host {
	/** A Worker, or something that talks like one, that answers the py.worker protocol. */
	makeWorker: () => Worker;
	/** Called once; `load` is then called whenever the host has a file to show. */
	connect(load: (snap: Snapshot, run: boolean) => void): void;
	/** The current solution changed (debounced). Only sent while showing the host's file. */
	save(snap: Snapshot): void;
	/** Ask the host to send its file again (after looking at an example). */
	reload(): void;
	/** The step changed. */
	step(mark: StepMark): void;
}
