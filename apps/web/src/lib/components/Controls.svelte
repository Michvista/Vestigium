<script lang="ts">
	import { SPEEDS, type Player } from '../store/player.svelte';

	let { p }: { p: Player } = $props();
	const runLabel = $derived(p.running ? 'Running…' : p.status === 'loading' ? p.lang === 'python' ? 'Loading Python…' : 'Starting…' : p.stale ? 'Run again' : 'Run');
</script>

<div class="controls" role="toolbar" aria-label="Playback">
	<button class="btn primary run" onclick={() => p.execute()} disabled={p.running || p.status === 'loading'}>
		<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M7 4l13 8-13 8z" fill="currentColor" /></svg>
		{runLabel}
	</button>
	<div class="transport">
		<button class="btn icon" onclick={() => p.back()} disabled={!p.trace || p.index === 0} aria-label="Back (left arrow)">
			<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M15 5l-7 7 7 7" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round" /></svg>
		</button>
		<button class="btn icon play" onclick={() => p.toggle()} disabled={!p.trace} aria-label={p.playing ? 'Pause (space)' : 'Play (space)'}>
			{#if p.playing}
				<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" /><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" /></svg>
			{:else}
				<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M8 5l11 7-11 7z" fill="currentColor" /></svg>
			{/if}
		</button>
		<button class="btn icon" onclick={() => p.next()} disabled={!p.trace || p.index >= p.total - 1} aria-label="Next (right arrow)">
			<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 5l7 7-7 7" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round" /></svg>
		</button>
	</div>
	<input
		class="scrub"
		type="range"
		min="0"
		max={Math.max(0, p.total - 1)}
		value={p.index}
		disabled={!p.trace}
		oninput={(e) => {
			p.pause();
			p.seek(+(e.currentTarget as HTMLInputElement).value);
		}}
		aria-label="Scrubber"
	/>
	<span class="count mono">{p.trace ? `${p.index + 1}/${p.total}` : '–'}</span>
	<label class="speed">
		<span class="sr-only">Speed</span>
		<select bind:value={p.speed} aria-label="Speed">
			{#each SPEEDS as s}<option value={s}>{s}×</option>{/each}
		</select>
	</label>
</div>

<style>
	.controls {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px 14px;
		background: var(--bg-2);
		border-top: 1px solid var(--line);
	}
	.transport {
		display: flex;
		gap: 6px;
	}
	.play {
		background: var(--panel-2);
		border-color: var(--amber);
		color: var(--amber);
	}
	.scrub {
		flex: 1;
		min-width: 60px;
		accent-color: var(--amber);
	}
	.count {
		font-size: 12px;
		color: var(--muted);
		min-width: 62px;
		text-align: right;
	}
	select {
		background: var(--panel-2);
		border: 1px solid var(--line-2);
		border-radius: 999px;
		height: 36px;
		padding: 0 10px;
	}
	@media (max-width: 760px) {
		.controls {
			display: grid;
			grid-template-columns: auto 1fr auto;
			grid-template-areas: 'run transport speed' 'scrub scrub count';
			gap: 6px 8px;
			padding: 8px 10px calc(8px + env(safe-area-inset-bottom));
		}
		.run {
			grid-area: run;
			padding: 0 14px;
		}
		.transport {
			grid-area: transport;
			justify-content: center;
		}
		.speed {
			grid-area: speed;
		}
		.scrub {
			grid-area: scrub;
			height: 24px;
		}
		.count {
			grid-area: count;
			min-width: 0;
		}
		.btn.icon {
			width: 46px;
			height: 42px;
		}
	}
</style>
