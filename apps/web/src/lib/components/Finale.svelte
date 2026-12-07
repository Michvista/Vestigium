<script lang="ts">
	import type { Player } from '../store/player.svelte';
	import { buildPanels } from '../viz/choose';
	import SceneView from './SceneView.svelte';

	let { p }: { p: Player } = $props();

	// The filmstrip: the steps with the biggest changes, each as a small picture of its busiest panel.
	const frames = $derived.by(() => {
		const run = p.run;
		if (!run) return [];
		return p.filmstrip().map((i) => {
			const panels = buildPanels(run, i, p.prefs, p.pinned);
			const main = panels.find((x) => x.subject.kind !== 'vars') ?? panels[0];
			return { i, scene: main?.scene, sentence: run.changesAt(i).sentence, line: run.trace.steps[i].ran };
		});
	});
</script>

<div class="finale" class:still={p.reducedMotion}>
	<div class="title">
		<span class="eyebrow">The whole run</span>
		<span class="sub">{frames.length} moments · tap one to jump back</span>
	</div>
	<ol class="strip">
		{#each frames as f, k (f.i)}
			<li style="--k:{k}">
				<button onclick={() => p.seek(f.i)} aria-label="Jump to step {f.i + 1}: {f.sentence}">
					<div class="thumb">
						{#if f.scene}<SceneView scene={f.scene} dur={0} mini />{/if}
					</div>
					<div class="cap">
						<span class="n mono">#{f.i + 1}{f.line ? ` · L${f.line}` : ''}</span>
						<span class="s">{f.sentence.replace(/`/g, '')}</span>
					</div>
				</button>
			</li>
		{/each}
	</ol>
</div>

<style>
	.finale {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 12px;
		border-radius: var(--radius);
		background: linear-gradient(180deg, rgba(255, 181, 71, 0.06), transparent);
		border: 1px solid rgba(255, 181, 71, 0.3);
		animation: rise 500ms var(--ease);
	}
	@keyframes rise {
		from {
			opacity: 0;
			transform: scale(1.04);
		}
	}
	.title {
		display: flex;
		gap: 10px;
		align-items: baseline;
	}
	.sub {
		font-size: 12px;
		color: var(--muted);
	}
	.strip {
		list-style: none;
		margin: 0;
		padding: 0 0 6px;
		display: flex;
		gap: 10px;
		overflow-x: auto;
		scroll-snap-type: x mandatory;
	}
	li {
		flex: none;
		scroll-snap-align: start;
		animation: shrink 450ms var(--ease) both;
		animation-delay: calc(var(--k) * 40ms);
	}
	.still li,
	.still {
		animation: none;
	}
	@keyframes shrink {
		from {
			opacity: 0;
			transform: translateY(12px) scale(1.3);
		}
	}
	li button {
		width: 150px;
		background: var(--panel);
		border: 1px solid var(--line);
		border-radius: 10px;
		padding: 6px;
		text-align: left;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	li button:hover {
		border-color: var(--amber);
	}
	.thumb {
		height: 76px;
		background: var(--bg-2);
		border-radius: 6px;
		overflow: hidden;
		pointer-events: none;
	}
	.cap {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.n {
		font-size: 10px;
		color: var(--amber);
	}
	.s {
		font-size: 11px;
		color: var(--text-2);
		line-height: 1.3;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
</style>
