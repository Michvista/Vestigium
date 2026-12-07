<script lang="ts">
	import { page } from '$app/state';
	import Studio from '#lib/components/Studio.svelte';
	import { api } from '#lib/store/api.js';

	const initial = async () => (await api.openShare(page.params.slug!)).snapshot;
</script>

<Studio {initial} source="shared" />
