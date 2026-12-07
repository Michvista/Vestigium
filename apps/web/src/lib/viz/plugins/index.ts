// The picture registry. A new topic is a new plugin file plus one line here.
import type { VizPlugin } from '../plugin';
import { arrayPlugin } from './array';
import { barsPlugin } from './bars';
import { alignedPlugin } from './aligned';
import { dpPlugin } from './dp';
import { gridPlugin } from './grid';
import { stackPlugin, queuePlugin } from './stackqueue';
import { heapPlugin } from './heap';
import { hashmapPlugin, setPlugin } from './hashmap';
import { linkedListPlugin } from './linkedlist';
import { binaryTreePlugin, naryTreePlugin } from './trees';
import { graphPlugin } from './graph';
import { unionFindPlugin } from './unionfind';
import { intervalsPlugin, fenwickPlugin, segmentPlugin } from './ranges';
import { objectsPlugin } from './objects';
import { varsPlugin, bitsPlugin, mathsPlugin } from './vars';
import { callTreePlugin } from './calltree';

export const plugins: VizPlugin[] = [
	arrayPlugin,
	barsPlugin,
	alignedPlugin,
	dpPlugin,
	gridPlugin,
	stackPlugin,
	queuePlugin,
	heapPlugin,
	hashmapPlugin,
	setPlugin,
	linkedListPlugin,
	binaryTreePlugin,
	naryTreePlugin,
	graphPlugin,
	unionFindPlugin,
	intervalsPlugin,
	fenwickPlugin,
	segmentPlugin,
	varsPlugin,
	bitsPlugin,
	mathsPlugin,
	callTreePlugin,
	objectsPlugin
];
