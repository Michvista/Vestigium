<script lang="ts">
	import Studio from '#lib/components/Studio.svelte';
	import { unpackHash } from '#lib/store/hashlink.js';

	// A link made without the server carries the solution after the #.
	const initial = () => unpackHash(location.hash);
</script>

<Studio {initial} />
