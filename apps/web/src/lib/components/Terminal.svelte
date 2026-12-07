<script lang="ts">
	let { text, error, typing = false, reducedMotion = false, prompt = '$ python solution.py' }: { text: string; error?: string | null; typing?: boolean; reducedMotion?: boolean; prompt?: string } = $props();

	let shown = $state('');
	let el: HTMLPreElement | undefined = $state();

	// In the finale the output is typed out; otherwise it is shown as it was at this step.
	$effect(() => {
		const full = text;
		if (!typing || reducedMotion) {
			shown = full;
			return;
		}
		shown = '';
		let i = 0;
		const id = setInterval(() => {
			i = Math.min(full.length, i + Math.max(1, Math.ceil(full.length / 60)));
			shown = full.slice(0, i);
			if (i >= full.length) clearInterval(id);
		}, 24);
		return () => clearInterval(id);
	});

	$effect(() => {
		void shown;
		if (el) el.scrollTop = el.scrollHeight;
	});
</script>

<div class="term" class:typing>
	<div class="bar"><i></i><i></i><i></i><span class="eyebrow">Terminal</span></div>
	<pre bind:this={el} aria-live="polite"><span class="prompt">{prompt}</span>
{shown}{#if typing && shown.length < text.length}<span class="caret">▍</span>{/if}{#if error}<span class="err">{error}</span>{/if}</pre>
</div>

<style>
	.term {
		background: #070c18;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		display: flex;
		flex-direction: column;
		min-height: 0;
		height: 100%;
		overflow: hidden;
	}
	.bar {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 8px 12px;
		border-bottom: 1px solid var(--line);
	}
	.bar i {
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: var(--line-2);
	}
	.bar .eyebrow {
		margin-left: 6px;
	}
	pre {
		margin: 0;
		padding: 10px 14px 14px;
		font-family: var(--mono);
		font-size: 13px;
		line-height: 1.55;
		color: var(--text);
		overflow: auto;
		flex: 1;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.prompt {
		color: var(--muted);
	}
	.err {
		color: var(--red);
	}
	.caret {
		color: var(--amber);
		animation: blink 0.9s steps(1) infinite;
	}
	@keyframes blink {
		50% {
			opacity: 0;
		}
	}
</style>
