import type { Changes } from '../model/diff';
import type { Subject } from '../model/subjects';
import type { Step, Trace } from '../model/types';
import type { RunCache } from './run';
import type { Scene } from './scene';

/** Everything a picture plugin may look at for one subject on one step. */
export interface VizContext {
	trace: Trace;
	index: number;
	/** The step being shown. Its state is the state after `step.ran` finished. */
	step: Step;
	/** The step before, i.e. the state before `step.ran` ran. */
	previous?: Step;
	subject: Subject;
	changes: Changes;
	/** Run-wide memo, so layouts can be computed from the whole run, not one step. */
	run: RunCache;
}

/**
 * A picture type. `matches` scores how well it fits (0 = not applicable, 1 = certain);
 * `draw` returns the picture. Adding a topic means adding a plugin, never editing the player.
 */
export interface VizPlugin {
	id: string;
	label: string;
	kinds: Subject['kind'][];
	/** Listed under "Show as" when it matches, but never picked automatically. */
	offerOnly?: boolean;
	matches(ctx: VizContext): number;
	draw(ctx: VizContext): Scene;
}
