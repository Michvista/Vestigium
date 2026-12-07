<script lang="ts">
	import '../app.css';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>Vestigium · watch your solution run</title>
	<meta name="description" content="Paste a Python solution and an input. Watch the data change at every line." />
	<meta name="theme-color" content="#0b1222" />
</svelte:head>

{@render children()}
