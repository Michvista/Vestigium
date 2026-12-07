<script lang="ts">
	import type { Panel } from '../viz/choose';
	import SceneView from './SceneView.svelte';

	let { panel, dur, pinned, onShowAs, onPin }: { panel: Panel; dur: number; pinned: boolean; onShowAs: (id: string) => void; onPin: () => void } = $props();

	const title = $derived(
		panel.subject.kind === 'vars'
			? 'Variables'
			: panel.subject.kind === 'calls'
				? 'Calls'
				: panel.subject.kind === 'nodes'
					? `${panel.subject.cls} nodes`
					: panel.subject.name
	);
</script>

<section class="panel card" class:pinned aria-label={title}>
	<header>
		<span class="name mono">{title}</span>
		<span class="kind">{panel.plugin.label}</span>
		<span class="grow"></span>
		{#if panel.options.length > 1}
			<label class="showas">
				<span>Show as</span>
				<select value={panel.plugin.id} onchange={(e) => onShowAs((e.currentTarget as HTMLSelectElement).value)}>
					{#each panel.options as o}
						<option value={o.id}>{o.label}{o.auto ? '' : ' (choose)'}</option>
					{/each}
				</select>
			</label>
		{/if}
		<button class="pin" class:on={pinned} onclick={onPin} aria-pressed={pinned} title={pinned ? 'Unpin' : 'Pin to keep this picture in place'}>
			<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M14 3l7 7-3 1-4 4 1 5-2 1-4-5-5 5-1-1 5-5-5-4 1-2 5 1 4-4z" fill="currentColor" /></svg>
			<span class="sr-only">{pinned ? 'Unpin' : 'Pin'}</span>
		</button>
	</header>
	<div class="body">
		<SceneView scene={panel.scene} {dur} />
	</div>
</section>

<style>
	.panel {
		padding: 10px 12px 12px;
		min-width: 0;
	}
	.panel.pinned {
		border-color: rgba(255, 181, 71, 0.45);
	}
	header {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-bottom: 6px;
		min-height: 30px;
		flex-wrap: wrap;
	}
	.name {
		font-weight: 600;
		color: var(--text);
	}
	.kind {
		font-size: 12px;
		color: var(--muted);
	}
	.grow {
		flex: 1;
	}
	.showas {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		color: var(--muted);
	}
	select {
		background: var(--bg-2);
		border: 1px solid var(--line-2);
		border-radius: 8px;
		padding: 4px 8px;
		font-size: 13px;
	}
	.pin {
		width: 30px;
		height: 30px;
		border-radius: 8px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--muted);
		display: grid;
		place-items: center;
	}
	.pin:hover {
		border-color: var(--line-2);
	}
	.pin.on {
		color: var(--amber);
		border-color: rgba(255, 181, 71, 0.45);
	}
	.body {
		overflow-x: auto;
	}
</style>
