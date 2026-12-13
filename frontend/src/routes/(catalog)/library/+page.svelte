<script lang="ts">
	import Add from '$lib/components/Add.svelte';
	import LibraryBrowser from '$lib/components/LibraryBrowser.svelte';
	import { library } from '$lib/library.svelte';
	import { t } from '$lib/i18n/state.svelte';
</script>

<svelte:head>
	<title>{t('nav.library')} · easybook</title>
</svelte:head>

<div class="page">
	<section class="intro">
		<div class="intro-head">
			<h1>{t('nav.library')}</h1>
			<Add folder="" />
		</div>
		<p>
			{t('books.count', { count: library.total })}
			· {t('home.in')} <code>books/</code>, {t('home.live')}
		</p>
	</section>

	{#if library.error && library.books.length === 0}
		<p class="notice">
			{t('home.error', { error: library.error })}
			<button onclick={() => location.reload()}>{t('home.retry')}</button>
		</p>
	{:else if library.books.length === 0}
		<p class="notice">
			{t('home.emptyBefore')} <code>books/</code> {t('home.emptyAfter')}
		</p>
	{:else}
		<!-- Le catalogue complet : recherche, filtres par format et par type,
		     catégories (séries) puis livres de la racine. L'accueil, lui, ne garde
		     que la poursuite de lecture et les nouveautés. -->
		<LibraryBrowser scope="" categories />
	{/if}
</div>
