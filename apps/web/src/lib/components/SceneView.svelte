<script lang="ts">
	import type { Scene, Item, Tone } from '../viz/scene';
	import { TONE_WORD } from '../viz/scene';

	let { scene, dur = 350, mini = false }: { scene: Scene; dur?: number; mini?: boolean } = $props();

	const R = 7;

	function path(a: Extract<Item, { kind: 'arrow' }>) {
		const bend = a.bend ?? 0;
		if (!bend) return `M ${a.x1} ${a.y1} L ${a.x2} ${a.y2}`;
		const mx = (a.x1 + a.x2) / 2;
		const my = (a.y1 + a.y2) / 2;
		const dx = a.x2 - a.x1;
		const dy = a.y2 - a.y1;
		const len = Math.hypot(dx, dy) || 1;
		// bend perpendicular to the line; for horizontal lines positive bends go down
		const nx = -dy / len;
		const ny = dx / len;
		const s = Math.abs(dx) >= Math.abs(dy) ? (ny >= 0 ? 1 : -1) : 1;
		return `M ${a.x1} ${a.y1} Q ${mx + nx * bend * 2 * s} ${my + ny * bend * 2 * s} ${a.x2} ${a.y2}`;
	}

	function mid(a: Extract<Item, { kind: 'arrow' }>) {
		const bend = a.bend ?? 0;
		return { x: (a.x1 + a.x2) / 2, y: (a.y1 + a.y2) / 2 + bend };
	}

	const fontFor = (text: string, w: number) => {
		const n = Math.max(1, text.length);
		return Math.max(9, Math.min(15, (w - 8) / (n * 0.62)));
	};

	let legend = $derived((scene.legend ?? []).filter((t: Tone) => TONE_WORD[t]));
</script>

<div class="scene" class:mini style="--d:{dur}ms">
	<svg
		viewBox="0 0 {scene.width} {scene.height}"
		width={mini ? '100%' : scene.width}
		height={mini ? '100%' : scene.height}
		style={mini ? '' : `max-width:100%; height:auto`}
		preserveAspectRatio="xMidYMid meet"
		role="img"
		aria-label="picture"
	>
		<defs>
			{#each ['base', 'muted', 'changed', 'read', 'returned', 'current'] as t}
				<marker id="head-{t}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
					<path d="M 0 0 L 10 5 L 0 10 z" class="head tone-{t}" />
				</marker>
			{/each}
		</defs>

		{#each scene.items.filter((i) => i.kind === 'band') as b (b.key)}
			{#if b.kind === 'band'}
				<g class="band tone-{b.tone}" style="transform: translate({b.x}px, {b.y}px)">
					<rect width={b.w} height={b.h} rx="10" />
					{#if b.label}<text x={b.w - 6} y={-5} text-anchor="end" class="bandlabel">{b.label}</text>{/if}
				</g>
			{/if}
		{/each}

		{#each scene.items.filter((i) => i.kind === 'arrow') as a (a.key)}
			{#if a.kind === 'arrow'}
				<g class="arrow tone-{a.tone ?? 'base'}" class:thin={a.thin} class:dashed={a.dashed}>
					<path d={path(a)} marker-end={a.head ? `url(#head-${a.tone && ['base', 'muted', 'changed', 'read', 'returned', 'current'].includes(a.tone) ? a.tone : 'base'})` : undefined} />
					{#if a.label}
						{@const m = mid(a)}
						<text x={m.x} y={m.y - 4} text-anchor="middle" class="alabel">{a.label}</text>
					{/if}
				</g>
			{/if}
		{/each}

		{#each scene.items.filter((i) => i.kind === 'box') as b (b.key)}
			{#if b.kind === 'box'}
				<g class="box tone-{b.tone ?? 'base'} shape-{b.shape ?? 'rect'}" style="transform: translate({b.x}px, {b.y}px)">
					{#if b.shape === 'circle'}
						<circle cx={b.w / 2} cy={b.h / 2} r={b.w / 2} class="body" />
						{#if b.ring}<circle cx={b.w / 2} cy={b.h / 2} r={b.w / 2 + 4} class="ring" />{/if}
					{:else}
						<rect width={b.w} height={b.h} rx={b.shape === 'pill' ? b.h / 2 : b.shape === 'bar' ? 4 : R} class="body" style="height:{b.h}px" />
						{#if b.ring}<rect x="-4" y="-4" width={b.w + 8} height={b.h + 8} rx={R + 3} class="ring" />{/if}
					{/if}
					{#if b.header}
						<text x="10" y="17" class="header">{b.header}</text>
						{#each b.lines ?? [] as line, i}
							<text x="10" y={38 + i * 16} class="line">{line}</text>
						{/each}
					{:else if b.shape === 'bar'}
						<text x={b.w / 2} y={b.h - 7} text-anchor="middle" class="value small">{b.text}</text>
					{:else}
						<text x={b.w / 2} y={b.sub ? b.h / 2 + 1 : b.h / 2 + 5} text-anchor="middle" class="value" style="font-size:{fontFor(b.text, b.w)}px">{b.text}</text>
						{#if b.sub}<text x={b.w / 2} y={b.h / 2 + 14} text-anchor="middle" class="sub">{b.sub}</text>{/if}
					{/if}
					{#if b.badge && !mini}
						<g class="badge" transform="translate({b.shape === 'circle' ? b.w - 6 : b.w - 4}, -6)">
							<rect x={-(b.badge.length * 5.6 + 8)} y="-7" width={b.badge.length * 5.6 + 10} height="14" rx="7" />
							<text x={-(b.badge.length * 5.6 + 8) / 2 + 1} y="3.5" text-anchor="middle">{b.badge}</text>
						</g>
					{/if}
				</g>
			{/if}
		{/each}

		{#each scene.items.filter((i) => i.kind === 'pointer') as p (p.key)}
			{#if p.kind === 'pointer'}
				{@const lvl = (p.level ?? 0) * 16}
				<g class="pointer tone-{p.tone ?? 'current'}" style="transform: translate({p.x}px, {p.y}px)">
					{#if p.dir === 'up'}
						<path d="M 0 2 L -5 10 L 5 10 z" class="tip" />
						<line x1="0" y1="10" x2="0" y2={18 + lvl} />
						<text x="0" y={30 + lvl} text-anchor="middle">{p.text}</text>
					{:else}
						<path d="M 0 -2 L -5 -10 L 5 -10 z" class="tip" />
						<line x1="0" y1="-10" x2="0" y2={-16 - lvl} />
						<text x="0" y={-20 - lvl} text-anchor="middle">{p.text}</text>
					{/if}
				</g>
			{/if}
		{/each}

		{#each scene.items.filter((i) => i.kind === 'text') as t (t.key)}
			{#if t.kind === 'text'}
				<text
					x={t.x}
					y={t.y}
					text-anchor={t.anchor ?? 'start'}
					class="label tone-{t.tone ?? 'base'}"
					class:mono={t.mono}
					style="font-size:{t.size ?? 12}px; font-weight:{t.weight ?? 400}">{t.text}</text
				>
			{/if}
		{/each}
	</svg>
	{#if !mini && (scene.note || legend.length)}
		<div class="foot">
			{#if scene.note}<span class="note">{scene.note}</span>{/if}
			{#each legend as t}
				<span class="key tone-{t}"><i></i>{TONE_WORD[t]}</span>
			{/each}
		</div>
	{/if}
</div>

<style>
	.scene {
		overflow: auto;
		max-width: 100%;
	}
	.scene.mini {
		overflow: hidden;
		width: 100%;
		height: 100%;
	}
	svg {
		display: block;
		overflow: visible;
		font-family: var(--mono);
		font-variant-ligatures: none;
	}
	g.box,
	g.pointer,
	g.band {
		transition: transform var(--d) var(--ease);
	}
	g.box {
		animation: enter var(--d) var(--ease);
	}
	@keyframes enter {
		from {
			opacity: 0;
		}
	}
	.box .body {
		fill: var(--panel-2);
		stroke: var(--line-2);
		stroke-width: 1.5;
		transition: fill var(--d), stroke var(--d), height var(--d) var(--ease);
	}
	.box .ring {
		fill: none;
		stroke: var(--amber);
		stroke-width: 2;
		stroke-dasharray: 4 3;
	}
	.box .value {
		fill: var(--text);
		font-weight: 600;
	}
	.box .value.small {
		font-size: 11px;
	}
	.box .sub {
		fill: var(--muted);
		font-size: 10px;
	}
	.box .header {
		fill: var(--amber);
		font-size: 12px;
		font-weight: 600;
	}
	.box .line {
		fill: var(--text-2);
		font-size: 11px;
	}
	.shape-bar .body {
		fill: #2a3d6e;
	}
	.tone-changed .body {
		fill: var(--amber-soft);
		stroke: var(--amber);
	}
	.shape-bar.tone-changed .body {
		fill: var(--amber);
	}
	.tone-read .body {
		fill: var(--blue-soft);
		stroke: var(--blue);
	}
	.shape-bar.tone-read .body {
		fill: var(--blue);
	}
	.tone-returned .body {
		fill: var(--green-soft);
		stroke: var(--green);
	}
	.tone-hit .body {
		fill: var(--blue-soft);
		stroke: var(--blue);
	}
	.tone-miss .body {
		fill: var(--red-soft);
		stroke: var(--red);
		stroke-dasharray: 4 3;
	}
	.tone-done .body {
		fill: var(--teal-soft);
		stroke: var(--teal);
	}
	.shape-bar.tone-done .body {
		fill: var(--teal);
	}
	.tone-waiting .body {
		fill: var(--violet-soft);
		stroke: var(--violet);
	}
	.tone-current .body {
		stroke: var(--amber);
		stroke-width: 2;
	}
	.tone-faded {
		opacity: 0.28;
	}
	.box.tone-faded {
		transition: opacity var(--d), transform var(--d) var(--ease);
	}
	.tone-ghost .body {
		fill: transparent;
		stroke: var(--muted);
		stroke-dasharray: 3 3;
	}
	.tone-ghost .value {
		fill: var(--muted);
	}
	.tone-muted.box .body {
		fill: transparent;
		stroke: var(--line);
	}
	.tone-muted.box .value {
		fill: var(--muted);
	}

	.badge rect {
		fill: var(--bg);
		stroke: currentColor;
		stroke-width: 1;
	}
	.badge text {
		font-family: var(--font);
		font-size: 9px;
		font-weight: 800;
		fill: currentColor;
		letter-spacing: 0.02em;
	}
	.badge {
		color: var(--muted);
	}
	.tone-changed .badge {
		color: var(--amber);
	}
	.tone-read .badge,
	.tone-hit .badge {
		color: var(--blue);
	}
	.tone-miss .badge,
	.tone-error .badge {
		color: var(--red);
	}
	.tone-returned .badge {
		color: var(--green);
	}
	.tone-done .badge {
		color: var(--teal);
	}
	.tone-waiting .badge {
		color: var(--violet);
	}
	.tone-current .badge {
		color: var(--amber);
	}

	.arrow path {
		fill: none;
		stroke: var(--text-2);
		stroke-width: 1.8;
		transition: d var(--d) var(--ease), stroke var(--d);
	}
	.arrow.thin path {
		stroke-width: 1.1;
	}
	.arrow.dashed path {
		stroke-dasharray: 5 4;
	}
	.arrow.tone-muted path {
		stroke: var(--line-2);
	}
	.arrow.tone-changed path {
		stroke: var(--amber);
		stroke-width: 2.4;
	}
	.arrow.tone-read path {
		stroke: var(--blue);
		stroke-width: 2;
	}
	.arrow.tone-returned path {
		stroke: var(--green);
	}
	.head {
		fill: var(--text-2);
	}
	.head.tone-muted {
		fill: var(--line-2);
	}
	.head.tone-changed,
	.head.tone-current {
		fill: var(--amber);
	}
	.head.tone-read {
		fill: var(--blue);
	}
	.head.tone-returned {
		fill: var(--green);
	}
	.alabel {
		fill: var(--text-2);
		font-size: 11px;
		paint-order: stroke;
		stroke: var(--panel);
		stroke-width: 4px;
	}

	.pointer text {
		fill: var(--amber);
		font-size: 12px;
		font-weight: 600;
	}
	.pointer line {
		stroke: var(--amber);
		stroke-width: 1.5;
	}
	.pointer .tip {
		fill: var(--amber);
	}
	.pointer.tone-current text {
		fill: #ffd796;
	}
	.pointer.tone-current line,
	.pointer.tone-current .tip {
		stroke: #ffd796;
		fill: #ffd796;
	}

	.band rect {
		fill: var(--amber-soft);
		stroke: rgba(255, 181, 71, 0.45);
		stroke-dasharray: 5 4;
	}
	.band.tone-muted rect {
		fill: transparent;
		stroke: var(--line);
		stroke-dasharray: none;
	}
	.bandlabel {
		fill: var(--amber);
		font-size: 10px;
		font-family: var(--font);
		font-weight: 800;
	}

	.label {
		fill: var(--text);
		font-family: var(--font);
	}
	.label.mono {
		font-family: var(--mono);
	}
	.label.tone-muted {
		fill: var(--muted);
	}
	.label.tone-changed {
		fill: var(--amber);
	}

	.foot {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		align-items: center;
		padding: 6px 2px 0;
		font-size: 12px;
		color: var(--muted);
	}
	.key {
		display: inline-flex;
		align-items: center;
		gap: 5px;
	}
	.key i {
		width: 10px;
		height: 10px;
		border-radius: 3px;
		border: 1.5px solid var(--muted);
	}
	.key.tone-changed i {
		border-color: var(--amber);
		background: var(--amber-soft);
	}
	.key.tone-read i,
	.key.tone-hit i {
		border-color: var(--blue);
		background: var(--blue-soft);
	}
	.key.tone-returned i {
		border-color: var(--green);
		background: var(--green-soft);
	}
	.key.tone-done i {
		border-color: var(--teal);
		background: var(--teal-soft);
	}
	.key.tone-waiting i {
		border-color: var(--violet);
		background: var(--violet-soft);
	}
	.key.tone-miss i {
		border-color: var(--red);
		border-style: dashed;
	}
	.key.tone-current i {
		border-color: var(--amber);
	}
	.key.tone-faded i {
		opacity: 0.35;
	}
</style>
