<script lang="ts">
	import type { Player } from '../store/player.svelte';

	let { p }: { p: Player } = $props();
	let draft = $state('');

	function add() {
		const text = draft.trim();
		if (!text) return;
		p.addStep(text);
		draft = '';
	}
</script>

<div class="plain">
	<div class="head">
		<span class="eyebrow">Plain English</span>
		<label class="first" title="Hide the code until you have written three steps">
			<input type="checkbox" bind:checked={p.plainFirst} />
			<span>Plain English first</span>
		</label>
	</div>
	{#if p.codeHidden}
		<p class="hint">Write at least three steps in your own words. The code appears after that.</p>
	{/if}
	<ol>
		{#each p.steps as s, i (i)}
			<li class:lit={p.litSteps.includes(i)} class:linking={p.linking === i}>
				<span class="num">{i + 1}</span>
				<div class="body">
					<textarea rows="1" bind:value={s.text} aria-label="Step {i + 1}" oninput={(e) => {
						const t = e.currentTarget as HTMLTextAreaElement;
						t.style.height = 'auto';
						t.style.height = t.scrollHeight + 'px';
					}}></textarea>
					<div class="meta">
						<button class="link" onclick={() => (p.linking = p.linking === i ? null : i)} aria-pressed={p.linking === i}>
							{p.linking === i ? 'Done linking' : s.lines.length ? `Lines ${s.lines.join(', ')}` : 'Link lines'}
						</button>
						<button class="del" onclick={() => p.removeStep(i)} aria-label="Delete step {i + 1}">✕</button>
					</div>
				</div>
			</li>
		{/each}
	</ol>
	{#if p.linking !== null}
		<p class="hint linkhint">Tap line numbers in the code to link them to step {p.linking + 1}.</p>
	{/if}
	<form onsubmit={(e) => { e.preventDefault(); add(); }}>
		<input bind:value={draft} placeholder="Add a step, e.g. “check the middle”" aria-label="New step" />
		<button class="btn" type="submit" disabled={!draft.trim()}>Add</button>
	</form>
</div>

<style>
	.plain {
		display: flex;
		flex-direction: column;
		gap: 10px;
		height: 100%;
		min-height: 0;
		overflow: auto;
		padding: 12px;
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	.first {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		color: var(--muted);
	}
	.first input {
		accent-color: var(--amber);
	}
	ol {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	li {
		display: flex;
		gap: 10px;
		padding: 10px;
		border-radius: 12px;
		border: 1px solid var(--line);
		background: var(--panel);
		transition: border-color var(--dur), background var(--dur), box-shadow var(--dur);
	}
	li.lit {
		border-color: var(--amber);
		background: var(--amber-soft);
		box-shadow: 0 0 0 3px rgba(255, 181, 71, 0.08);
	}
	li.linking {
		border-color: var(--violet);
	}
	.num {
		flex: none;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--panel-2);
		color: var(--text-2);
		font-weight: 800;
		font-size: 12px;
	}
	li.lit .num {
		background: var(--amber);
		color: #1c1405;
	}
	.body {
		flex: 1;
		min-width: 0;
	}
	textarea {
		width: 100%;
		resize: none;
		background: transparent;
		border: none;
		padding: 0;
		font-size: 14px;
		line-height: 1.45;
		overflow: hidden;
		field-sizing: content;
	}
	textarea:focus {
		outline: none;
	}
	.meta {
		display: flex;
		justify-content: space-between;
		margin-top: 6px;
	}
	.link,
	.del {
		background: none;
		border: none;
		padding: 2px 0;
		font-size: 12px;
		color: var(--violet);
		font-weight: 600;
	}
	.del {
		color: var(--muted);
	}
	.hint {
		margin: 0;
		font-size: 13px;
		color: var(--text-2);
	}
	.linkhint {
		color: var(--violet);
	}
	form {
		display: flex;
		gap: 8px;
		margin-top: auto;
	}
	form input {
		flex: 1;
		min-width: 0;
		background: var(--bg-2);
		border: 1px solid var(--line-2);
		border-radius: 999px;
		padding: 0 14px;
		height: 36px;
	}
</style>
