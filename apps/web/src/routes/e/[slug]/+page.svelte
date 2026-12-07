<script lang="ts">
	import { page } from '$app/state';
	import Studio from '#lib/components/Studio.svelte';
	import { loadExample } from '#lib/store/examples.js';

	const initial = async () => {
		const ex = await loadExample(page.params.slug!);
		return ex ? { title: ex.title, code: ex.code, inputs: ex.inputs, steps: ex.steps, prefs: {}, plainFirst: false } : null;
	};
</script>

<Studio {initial} source="example" />
