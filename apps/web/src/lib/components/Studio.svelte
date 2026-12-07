<script lang="ts">
	import { onMount } from 'svelte';
	import { flip } from 'svelte/animate';
	import { Player } from '../store/player.svelte';
	import { blankSnapshot, type Snapshot } from '../store/snapshot';
	import { local, type LocalSolution } from '../store/local';
	import { api, type ExampleSummary } from '../store/api';
	import { listExamples, loadExample } from '../store/examples';
	import { packHash } from '../store/hashlink';
	import type { Host } from '../host';
	import Editor from './Editor.svelte';
	import PicturePanel from './PicturePanel.svelte';
	import CallStack from './CallStack.svelte';
	import Terminal from './Terminal.svelte';
	import Controls from './Controls.svelte';
	import PlainEnglish from './PlainEnglish.svelte';
	import Inputs from './Inputs.svelte';
	import Finale from './Finale.svelte';

	let {
		initial = async () => null,
		source = 'draft',
		host
	}: { initial?: () => Promise<Snapshot | null>; source?: 'draft' | 'shared' | 'example'; host?: Host } = $props();

	const p = new Player();
	let tab = $state<'code' | 'plain' | 'term'>('code');
	let examples = $state<ExampleSummary[]>([]);
	let mine = $state<LocalSolution[]>([]);
	let menu = $state<'open' | null>(null);
	let toast = $state<{ text: string; link?: string } | null>(null);
	let savedId = $state<string | null>(null);
	let ready = $state(false);
	/** In a host (VS Code), whether the host's file is showing rather than an example. */
	let showingFile = $state(true);

	onMount(() => {
		if (host) {
			p.attach(host.makeWorker);
			host.connect((snap, run) => {
				showingFile = true;
				p.load(snap);
				ready = true;
				if (run) p.execute();
			});
			listExamples().then((e) => (examples = e));
			return;
		}
		p.attach(() => new Worker(new URL('../engine/py.worker.ts', import.meta.url), { type: 'module' }));
		(async () => {
			const snap = (await initial().catch(() => null)) ?? (await local.loadDraft().catch(() => undefined)) ?? blankSnapshot();
			p.load(snap);
			ready = true;
			// Examples and shared links start playing straight away.
			if (source !== 'draft') p.execute();
		})();
		listExamples().then((e) => (examples = e));
		local.all().then((m) => (mine = m.sort((a, b) => b.savedAt - a.savedAt))).catch(() => {});
	});

	// Keep the current work on this device.
	$effect(() => {
		if (!ready) return;
		const snap = p.snapshot();
		if (host && !showingFile) return;
		const id = setTimeout(() => (host ? host.save(snap) : local.saveDraft(snap).catch(() => {})), 400);
		return () => clearTimeout(id);
	});

	// A host editor mirrors the arrow.
	$effect(() => {
		host?.step({ ran: showingFile ? (step?.ran ?? null) : null, next: showingFile ? (step?.next ?? null) : null, error: showingFile ? errorLine : null });
	});

	// The finale slides the terminal up; on a phone that means showing the Terminal tab.
	$effect(() => {
		if (p.finale) tab = 'term';
	});

	// The input boxes follow the method signature.
	$effect(() => {
		void p.code;
		if (ready) p.redetect();
	});

	const panels = $derived(p.trace && !p.stale ? p.panels() : []);
	const step = $derived(p.trace && !p.stale ? p.step : undefined);
	const changes = $derived(step ? p.changes : null);
	const sentence = $derived(changes?.sentence ?? '');
	const errorLine = $derived(
		p.outcome?.kind === 'syntax' ? p.outcome.line : step?.event === 'exception' && step.error ? step.ran : null
	);
	// The answer is printed after the last traced line, so the last step shows the whole output.
	const terminalText = $derived(
		p.trace && (p.finale || p.index === p.total - 1) ? p.trace.stdout : (step?.stdout ?? '')
	);
	const ts = $derived(p.lang === 'typescript');
	const kt = $derived(p.lang === 'kotlin');
	const langName = $derived(ts ? 'TypeScript' : kt ? 'Kotlin' : 'Python');
	const terminalError = $derived.by(() => {
		const o = p.outcome;
		if (!o) return null;
		if (o.kind === 'syntax') {
			if (ts) return `solution.ts:${o.line}:${o.col} - error: ${o.msg}`;
			if (kt) return `solution.kt:${o.line}:${o.col}: error: ${o.msg}`;
			return `  File "solution.py", line ${o.line}\nSyntaxError: ${o.msg}`;
		}
		if (o.kind === 'timeout') return `Stopped: the code ran for more than 10 seconds, so ${ts || kt ? 'it' : 'Python'} was restarted.`;
		if (o.kind === 'crash') return `${ts || kt ? 'The runner' : 'Python'} stopped: ${o.msg}`;
		if (o.kind === 'input') return `Input: ${o.msg}`;
		if (o.kind === 'trace' && p.index === p.total - 1 && o.trace.error) {
			return o.trace.error === 'step_limit'
				? `Stopped after ${o.trace.steps.length} steps (the step limit). Playing what was recorded.`
				: o.trace.error;
		}
		if (step?.event === 'exception' && step.error) return step.error;
		return null;
	});
	const linkedLines = $derived(p.linking !== null ? (p.steps[p.linking]?.lines ?? []) : p.litSteps.flatMap((i) => p.steps[i]?.lines ?? []));

	function parts(s: string) {
		return s.split('`').map((t, i) => ({ t, code: i % 2 === 1 }));
	}

	function onKey(e: KeyboardEvent) {
		const el = e.target as HTMLElement;
		if (el.closest('.cm-editor, input, textarea, select, [contenteditable]')) return;
		if (e.key === 'ArrowRight') {
			e.preventDefault();
			p.next();
		} else if (e.key === 'ArrowLeft') {
			e.preventDefault();
			p.back();
		} else if (e.key === ' ') {
			e.preventDefault();
			if (p.trace) p.toggle();
			else p.execute();
		} else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
			p.execute();
		}
	}

	function flash(text: string, link?: string) {
		toast = { text, link };
		setTimeout(() => {
			if (toast?.text === text) toast = null;
		}, link ? 12000 : 3500);
	}

	async function openExample(slug: string) {
		menu = null;
		const ex = await loadExample(slug);
		if (!ex) return flash('That example could not be loaded');
		savedId = null;
		showingFile = false;
		p.load({ title: ex.title, code: ex.code, inputs: ex.inputs, steps: ex.steps, prefs: {}, plainFirst: false });
		if (!host) history.replaceState(history.state, '', `/e/${slug}`);
		p.execute();
	}

	function openMine(s: LocalSolution) {
		menu = null;
		savedId = s.id;
		p.load(s.snapshot);
		history.replaceState(history.state, '', '/');
	}

	function fresh() {
		menu = null;
		savedId = null;
		p.reset();
		history.replaceState(history.state, '', '/');
	}

	async function save() {
		const snapshot = p.snapshot();
		const existing = savedId ? await local.get(savedId) : undefined;
		const rec: LocalSolution = existing ?? { id: crypto.randomUUID(), snapshot, savedAt: Date.now() };
		rec.snapshot = snapshot;
		rec.savedAt = Date.now();
		let where = 'on this device and on the server';
		try {
			if (rec.remoteId && rec.editToken) await api.updateSolution(rec.remoteId, rec.editToken, snapshot);
			else {
				const made = await api.createSolution(snapshot);
				rec.remoteId = made.solution.id;
				rec.editToken = made.editToken;
			}
		} catch {
			where = 'on this device (the server could not be reached)';
		}
		await local.put(rec);
		savedId = rec.id;
		mine = (await local.all()).sort((a, b) => b.savedAt - a.savedAt);
		flash(`Saved ${where}`);
	}

	async function share() {
		const snapshot = p.snapshot();
		let link: string;
		try {
			const { slug } = await api.share(snapshot);
			link = `${location.origin}/s/${slug}`;
		} catch {
			link = `${location.origin}/#${await packHash(snapshot)}`;
		}
		try {
			await navigator.clipboard.writeText(link);
			flash('Link copied', link);
		} catch {
			flash('Share this link', link);
		}
	}

	const topics = $derived.by(() => {
		const m = new Map<string, ExampleSummary[]>();
		for (const e of examples) m.set(e.topic, [...(m.get(e.topic) ?? []), e]);
		return [...m];
	});
</script>

<svelte:window onkeydown={onKey} />

<div class="studio" style="--dur:{p.moveMs}ms" data-tab={tab}>
	<header class="top">
		<a class="brand" href={host ? undefined : '/'} aria-label="Vestigium home">
			<svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
				<rect x="2" y="2" width="28" height="28" rx="9" fill="#182647" stroke="#ffb547" stroke-width="2" />
				<path d="M9 10l7 13 7-13" fill="none" stroke="#ffb547" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
			</svg>
			<span>Vestigium</span>
		</a>
		<input class="title" bind:value={p.title} aria-label="Solution title" />
		<span class="grow"></span>
		<div class="menuwrap">
			<button class="btn ghost" onclick={() => (menu = menu ? null : 'open')} aria-expanded={menu === 'open'}>Open ▾</button>
			{#if menu === 'open'}
				<div class="menu card" role="menu">
					{#if host}
						{#if !showingFile}<button class="item new" onclick={() => { menu = null; host.reload(); }}>← Back to your file</button>{/if}
					{:else}
						<button class="item new" onclick={fresh}>+ New solution</button>
					{/if}
					{#if mine.length && !host}
						<div class="group eyebrow">Saved on this device</div>
						{#each mine.slice(0, 8) as s (s.id)}
							<button class="item" onclick={() => openMine(s)}>{s.snapshot.title}<small>{new Date(s.savedAt).toLocaleDateString()}</small></button>
						{/each}
					{/if}
					<div class="group eyebrow">Examples, one per topic</div>
					{#each topics as [topic, list]}
						<div class="topic">{topic}</div>
						{#each list as e (e.slug)}
							<button class="item" onclick={() => openExample(e.slug)}>{e.title}</button>
						{/each}
					{/each}
				</div>
			{/if}
		</div>
		{#if !host}
			<button class="btn ghost" onclick={save}>Save</button>
			<button class="btn" onclick={share}>Share</button>
		{/if}
	</header>

	{#if source === 'shared'}<div class="ribbon">Opened from a shared link · your changes stay on this device until you save or share</div>{/if}

	<main class="main">
		<section class="col plain card" aria-label="Plain English">
			<PlainEnglish {p} />
		</section>

		<section class="col code card" aria-label="Code">
			{#if p.codeHidden}
				<div class="hidden-code">
					<span class="eyebrow">Plain English first</span>
					<p>Write {3 - p.steps.filter((s) => s.text.trim()).length} more step(s) in the Plain English panel and your code will appear.</p>
				</div>
			{:else}
				<div class="codehead">
					<span class="eyebrow">Code</span>
					<span class="mode">{p.info.mode === 'solution' ? ((ts || kt) && !p.info.className ? `function ${p.info.method}` : 'class Solution') : p.info.mode === 'design' ? 'design class' : 'script'}{ts || kt ? ` · ${langName}` : ''}</span>
					{#if p.stale}<span class="stale">edited · run again</span>{/if}
				</div>
				<div class="editorwrap">
					<Editor bind:code={p.code} lang={p.lang} ran={step?.ran ?? null} next={step?.next ?? null} error={errorLine} linked={linkedLines} linking={p.linking !== null} onLine={(l) => p.toggleLine(l)} />
				</div>
				<Inputs {p} />
			{/if}
		</section>

		<section class="col picture" aria-label="Picture">
			<div class="changed card" aria-live="polite">
				<span class="eyebrow">What changed</span>
				<span class="sentence">
					{#if p.running}
						Running your code…
					{:else if p.outcome?.kind === 'syntax'}
						Line {p.outcome.line} has a syntax error: {p.outcome.msg}
					{:else if p.outcome?.kind === 'timeout'}
						It ran for more than 10 seconds, so it was stopped.
					{:else if p.stale}
						The code changed. Run it again to see it move.
					{:else if step}
						{#each parts(sentence) as part}{#if part.code}<code>{part.t}</code>{:else}{part.t}{/if}{/each}
					{:else if p.status === 'loading'}
						{ts || kt ? 'Starting…' : `Loading Python${host ? '' : ' in your browser'}…`}
					{:else}
						Press Run to watch it go, line by line.
					{/if}
				</span>
				{#if step?.ran}<span class="line mono">line {step.ran}</span>{/if}
			</div>

			{#if p.finale}<Finale {p} />{/if}

			<div class="stage">
				<div class="panels">
					{#each panels as panel (panel.subject.key)}
						<div animate:flip={{ duration: p.moveMs }}>
							<PicturePanel
								{panel}
								dur={p.moveMs}
								pinned={p.pinned.includes(panel.subject.key)}
								onShowAs={(id) => p.setPref(panel.subject.key, id)}
								onPin={() => p.togglePin(panel.subject.key)}
							/>
						</div>
					{:else}
						<div class="empty card">
							<svg viewBox="0 0 120 60" width="160" aria-hidden="true">
								{#each [0, 1, 2, 3, 4] as i}
									<rect x={4 + i * 23} y="14" width="19" height="19" rx="4" fill="#182647" stroke={i === 2 ? '#ffb547' : '#2f4479'} stroke-width="1.5" />
								{/each}
								<path d="M56 50 l4 -8 l4 8z" fill="#ffb547" />
							</svg>
							<p>The picture of your data appears here, changing at every line.</p>
						</div>
					{/each}
				</div>
				{#if step && step.stack.length}
					<aside class="callstack card"><CallStack {step} params={p.trace?.analysis.params} /></aside>
				{/if}
			</div>
		</section>

		<section class="col term" class:raised={p.finale} aria-label="Terminal">
			<Terminal prompt={ts ? '$ npx tsx solution.ts' : kt ? '$ kotlinc solution.kt && kotlin SolutionKt' : '$ python solution.py'} text={terminalText} error={terminalError} typing={p.finale} reducedMotion={p.reducedMotion} />
		</section>
	</main>

	<nav class="tabs" aria-label="Panels">
		<button class:on={tab === 'code'} onclick={() => (tab = 'code')}>Code</button>
		<button class:on={tab === 'plain'} onclick={() => (tab = 'plain')}>Plain English</button>
		<button class:on={tab === 'term'} onclick={() => (tab = 'term')}>Terminal</button>
	</nav>

	<footer class="bottom">
		<Controls {p} />
	</footer>

	{#if toast}
		<div class="toast card" role="status">
			<span>{toast.text}</span>
			{#if toast.link}<input readonly value={toast.link} onfocus={(e) => (e.currentTarget as HTMLInputElement).select()} aria-label="Share link" />{/if}
			<button class="x" onclick={() => (toast = null)} aria-label="Close">✕</button>
		</div>
	{/if}
</div>

<style>
	.studio {
		display: flex;
		flex-direction: column;
		height: 100dvh;
		background:
			radial-gradient(1200px 500px at 70% -10%, rgba(108, 182, 255, 0.07), transparent 60%),
			radial-gradient(800px 400px at 0% 110%, rgba(255, 181, 71, 0.05), transparent 60%),
			var(--bg);
	}
	.top {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 10px 14px;
		border-bottom: 1px solid var(--line);
		background: rgba(11, 18, 34, 0.85);
		backdrop-filter: blur(8px);
		position: relative;
		z-index: 5;
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 8px;
		color: var(--text);
		text-decoration: none;
		font-weight: 800;
		font-size: 17px;
		letter-spacing: 0.01em;
	}
	.title {
		background: transparent;
		border: 1px solid transparent;
		border-radius: 8px;
		padding: 6px 8px;
		color: var(--text-2);
		min-width: 0;
		width: min(320px, 30vw);
	}
	.title:hover,
	.title:focus {
		border-color: var(--line-2);
		outline: none;
	}
	.grow {
		flex: 1;
	}
	.menuwrap {
		position: relative;
	}
	.menu {
		position: absolute;
		right: 0;
		top: 44px;
		width: 300px;
		max-height: 70vh;
		overflow: auto;
		padding: 8px;
		display: flex;
		flex-direction: column;
		box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
	}
	.menu .item {
		text-align: left;
		background: none;
		border: none;
		padding: 7px 10px;
		border-radius: 8px;
		display: flex;
		justify-content: space-between;
		gap: 8px;
	}
	.menu .item:hover {
		background: var(--panel-2);
	}
	.menu .item small {
		color: var(--muted);
	}
	.menu .new {
		color: var(--amber);
		font-weight: 700;
	}
	.menu .group {
		padding: 10px 10px 4px;
	}
	.menu .topic {
		padding: 6px 10px 0;
		font-size: 11px;
		color: var(--muted);
	}
	.ribbon {
		padding: 6px 14px;
		font-size: 12px;
		color: var(--amber);
		background: var(--amber-soft);
		border-bottom: 1px solid rgba(255, 181, 71, 0.25);
	}

	.main {
		flex: 1;
		display: grid;
		grid-template-columns: minmax(220px, 260px) minmax(360px, 0.85fr) minmax(420px, 1.6fr);
		grid-template-rows: minmax(0, 1fr) 132px;
		gap: 10px;
		padding: 10px;
		min-height: 0;
		transition: grid-template-rows var(--dur) var(--ease);
	}
	.main:has(.term.raised) {
		grid-template-rows: minmax(0, 1fr) 260px;
	}
	.col {
		min-height: 0;
		min-width: 0;
	}
	.plain {
		grid-column: 1;
		grid-row: 1;
		overflow: hidden;
	}
	.code {
		grid-column: 2;
		grid-row: 1;
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}
	.picture {
		grid-column: 3;
		grid-row: 1;
		display: flex;
		flex-direction: column;
		gap: 10px;
		overflow: auto;
		min-height: 0;
	}
	.term {
		grid-column: 1 / -1;
		grid-row: 2;
		min-height: 0;
	}

	.codehead {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 10px 12px 0;
	}
	.mode {
		font-size: 12px;
		color: var(--muted);
		font-family: var(--mono);
	}
	.stale {
		margin-left: auto;
		font-size: 12px;
		color: var(--amber);
	}
	.editorwrap {
		flex: 1;
		min-height: 0;
	}
	.hidden-code {
		padding: 20px;
	}
	.hidden-code p {
		color: var(--text-2);
	}

	.changed {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 12px 14px;
		position: sticky;
		top: 0;
		z-index: 2;
		background: rgba(19, 30, 56, 0.96);
		backdrop-filter: blur(6px);
	}
	.sentence {
		flex: 1;
		font-size: 16px;
		font-weight: 600;
		line-height: 1.35;
	}
	.sentence code {
		font-size: 14px;
		color: var(--amber);
		background: var(--amber-soft);
		padding: 1px 6px;
		border-radius: 6px;
	}
	.changed .line {
		font-size: 12px;
		color: var(--muted);
		white-space: nowrap;
	}

	.stage {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 210px;
		gap: 10px;
		align-items: start;
	}
	.stage:not(:has(.callstack)) {
		grid-template-columns: minmax(0, 1fr);
	}
	.panels {
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-width: 0;
	}
	.callstack {
		padding: 12px;
		position: sticky;
		top: 64px;
	}
	.empty {
		padding: 40px 20px;
		display: grid;
		place-items: center;
		text-align: center;
		color: var(--text-2);
	}

	.tabs {
		display: none;
	}
	.bottom {
		position: relative;
		z-index: 4;
	}

	.toast {
		position: fixed;
		left: 50%;
		bottom: 90px;
		transform: translateX(-50%);
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 10px 12px 10px 16px;
		z-index: 20;
		box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5);
		max-width: calc(100vw - 20px);
		animation: pop 250ms var(--ease);
	}
	@keyframes pop {
		from {
			opacity: 0;
			transform: translate(-50%, 10px);
		}
	}
	.toast input {
		background: var(--bg-2);
		border: 1px solid var(--line-2);
		border-radius: 8px;
		padding: 5px 8px;
		font-family: var(--mono);
		font-size: 12px;
		width: 260px;
		min-width: 0;
	}
	.toast .x {
		background: none;
		border: none;
		color: var(--muted);
	}

	/* ---------------------------------------------------------------- phones and narrow windows */
	@media (max-width: 1100px) {
		.main {
			display: flex;
			flex-direction: column;
			gap: 8px;
			padding: 8px;
			overflow: hidden;
		}
		.picture {
			order: 1;
			flex: 0 1 auto;
			max-height: 48dvh;
			min-height: 180px;
		}
		.changed {
			flex-wrap: wrap;
			gap: 4px 10px;
			padding: 10px 12px;
		}
		.changed .sentence {
			flex-basis: 100%;
			order: 3;
		}
		.plain,
		.code,
		.term {
			order: 2;
			flex: 1 1 0;
			display: none;
		}
		.studio[data-tab='code'] .code,
		.studio[data-tab='plain'] .plain {
			display: flex;
		}
		.studio[data-tab='plain'] .plain {
			flex-direction: column;
		}
		.studio[data-tab='term'] .term {
			display: block;
		}
		.term.raised {
			display: block;
			flex: 1 1 0;
		}
		.tabs {
			display: flex;
			gap: 4px;
			padding: 0 8px 6px;
		}
		.tabs button {
			flex: 1;
			height: 40px;
			border-radius: 10px;
			border: 1px solid var(--line);
			background: var(--panel);
			font-weight: 700;
			color: var(--text-2);
		}
		.tabs button.on {
			border-color: var(--amber);
			color: var(--amber);
			background: var(--amber-soft);
		}
		.stage {
			grid-template-columns: minmax(0, 1fr);
		}
		.callstack {
			position: static;
		}
		.title {
			display: none;
		}
		.sentence {
			font-size: 15px;
		}
	}
	@media (max-width: 520px) {
		.brand span {
			display: none;
		}
		.top {
			padding: 8px 10px;
			gap: 6px;
		}
		.top .btn {
			padding: 0 12px;
		}
	}
</style>
