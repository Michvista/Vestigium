<script lang="ts">
	import type { Step } from '../model/types';
	import { isSelf, show } from '../model/state';

	let { step, params = {} }: { step: Step; params?: Record<string, string[]> } = $props();

	const frames = $derived(
		step.stack.map((f, i) => ({
			key: `${i}:${f.fn}`,
			fn: f.fn === '<module>' ? 'main script' : f.fn,
			args: Object.entries(f.vars)
				.filter(([k]) => !isSelf(k) && (!params[f.fn] || params[f.fn].includes(k)))
				.slice(0, 3)
				.map(([k, v]) => `${k}=${show(step, v)}`.slice(0, 22))
				.join(', '),
			top: i === step.stack.length - 1
		}))
	);
	const returning = $derived(step.event === 'return' ? (step.value ? show(step, step.value) : 'None') : null);
</script>

<div class="stack" aria-label="Call stack">
	<div class="eyebrow">Call stack · {frames.length}</div>
	<ol>
		{#each [...frames].reverse() as f (f.key)}
			<li class:top={f.top} class:returning={f.top && returning !== null}>
				<span class="fn mono">{f.fn}</span>
				{#if f.args}<span class="args mono">{f.args}</span>{/if}
				{#if f.top && returning !== null}<span class="ret mono" title="returned">↩ {returning}</span>{/if}
			</li>
		{/each}
	</ol>
</div>

<style>
	.stack {
		min-width: 0;
	}
	ol {
		list-style: none;
		padding: 0;
		margin: 8px 0 0;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	li {
		background: var(--panel-2);
		border: 1px solid var(--line);
		border-radius: 10px;
		padding: 8px 10px;
		display: flex;
		flex-wrap: wrap;
		gap: 4px 8px;
		align-items: baseline;
		font-size: 12px;
		animation: slide var(--dur) var(--ease);
	}
	@keyframes slide {
		from {
			transform: translateY(-8px);
			opacity: 0;
		}
	}
	li.top {
		border-color: var(--amber);
	}
	li.returning {
		border-color: var(--green);
		background: var(--green-soft);
	}
	.fn {
		font-weight: 600;
		color: var(--text);
	}
	.args {
		color: var(--text-2);
		overflow-wrap: anywhere;
	}
	.ret {
		color: var(--green);
		font-weight: 600;
	}
</style>
