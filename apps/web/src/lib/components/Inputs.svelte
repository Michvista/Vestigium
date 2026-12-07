<script lang="ts">
	import type { Player } from '../store/player.svelte';

	let { p }: { p: Player } = $props();

	const fields = $derived(
		p.info.mode === 'solution'
			? p.info.params.map((x) => ({ name: x.name, hint: x.annotation }))
			: p.info.mode === 'design'
				? [
						{ name: 'operations', hint: `e.g. ["${p.info.className}", "${p.info.methods?.[0] ?? 'method'}"]` },
						{ name: 'arguments', hint: 'e.g. [[], [1]]' }
					]
				: []
	);
	const bad = $derived(p.outcome?.kind === 'input' ? p.outcome : null);
</script>

{#if fields.length}
	<div class="inputs">
		<span class="eyebrow">
			{p.info.mode === 'solution' ? `Input · ${p.info.method}()` : `Input · ${p.info.className}`}
		</span>
		{#each fields as f (f.name)}
			<label class:bad={bad && (bad.param === f.name || (!bad.param && f.name === fields[0].name))}>
				<span class="name mono">{f.name}</span>
				<input
					class="mono"
					value={p.inputs[f.name] ?? ''}
					oninput={(e) => (p.inputs[f.name] = (e.currentTarget as HTMLInputElement).value)}
					onkeydown={(e) => e.key === 'Enter' && p.execute()}
					placeholder={f.hint || 'LeetCode-style value'}
					spellcheck="false"
					autocomplete="off"
				/>
			</label>
		{/each}
		{#if bad}<p class="err">{bad.msg}</p>{/if}
	</div>
{/if}

<style>
	.inputs {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 10px 12px;
		border-top: 1px solid var(--line);
	}
	label {
		display: grid;
		grid-template-columns: minmax(70px, auto) 1fr;
		align-items: center;
		gap: 8px;
	}
	.name {
		font-size: 12px;
		color: var(--text-2);
	}
	input {
		background: var(--bg-2);
		border: 1px solid var(--line-2);
		border-radius: 8px;
		padding: 6px 10px;
		font-size: 13px;
		min-width: 0;
	}
	label.bad input {
		border-color: var(--red);
	}
	.err {
		margin: 0;
		color: var(--red);
		font-size: 12px;
	}
</style>
