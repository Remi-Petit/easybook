<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import Add from '$lib/components/Add.svelte';
	import LibraryBrowser from '$lib/components/LibraryBrowser.svelte';
	import { folderUrl, level, parentOf, segments, subtreeBooks } from '$lib/catalog';
	import { library } from '$lib/library.svelte';
	import { offline } from '$lib/offline/store.svelte';
	import { sync } from '$lib/offline/sync.svelte';
	import { t } from '$lib/i18n/state.svelte';

	const rel = $derived(page.params.path ?? '');

	// `books` et `folders` arrivent triés naturellement : filtrer suffit.
	const folder = $derived(library.folders.find((entry) => entry.rel === rel));

	// Un niveau du catalogue : ses sous-dossiers (présentés comme des tuiles)
	// puis ses livres. C'est récursif : un dossier dans un dossier se présente
	// de la même façon — c'est `LibraryBrowser` qui l'affiche et qui cherche.
	const current = $derived(level(library.folders, library.books, rel));
	const crumbs = $derived(segments(rel));
	const parent = $derived(parentOf(rel));

	// Le catalogue arrive après le premier rendu : tant qu'il est vide, on ne
	// peut pas conclure que le dossier n'existe pas.
	const loaded = $derived(library.books.length > 0 || library.folders.length > 0);
	const missing = $derived(loaded && !folder);

	// Un serveur injoignable compte comme hors ligne, même si le navigateur
	// reste connecté : voir l'accueil pour la règle complète.
	const connected = $derived(sync.online && library.status !== 'offline');

	// Hors connexion, un niveau ne montre que les livres de son sous-arbre qui
	// sont téléchargés : afficher une catégorie entière donnerait des liens qui
	// ne mènent nulle part.
	const downloaded = $derived(new Set(offline.items.map((item) => item.rel)));
	const available = $derived(
		subtreeBooks(library.books, rel).filter((book) => downloaded.has(book.rel))
	);

	// `/folder` sans chemin n'est pas une page : la racine du catalogue est `/`.
	$effect(() => {
		if (!rel) void goto('/', { replaceState: true });
	});
</script>

<svelte:head>
	<title>{folder?.name ?? t('folder.fallbackTitle')} · easybook</title>
</svelte:head>

<div class="page">
	{#if rel}
		<nav class="crumbs" aria-label={t('folder.breadcrumb')}>
			<a href="/">{t('nav.library')}</a>
			{#each crumbs as crumb, index (crumb.rel)}
				<span class="sep">/</span>
				{#if index === crumbs.length - 1}
					<span aria-current="page">{crumb.name}</span>
				{:else}
					<a href={folderUrl(crumb.rel)}>{crumb.name}</a>
				{/if}
			{/each}
		</nav>
	{/if}

	<section class="intro">
		<div class="intro-head">
			<h1>{folder?.name ?? crumbs.at(-1)?.name ?? ''}</h1>
			{#if rel && connected}<Add folder={rel} />{/if}
		</div>
		<p>
			{#if folder}
				{t('books.count', { count: folder.count })} ·
			{/if}
			<code>books/{rel}</code>
		</p>
	</section>

	{#if missing}
		<p class="notice">
			{t('folder.missing')}
			<a href={parent ? folderUrl(parent) : '/'}>{t('folder.back')}</a>
		</p>
	{:else if !connected && available.length === 0}
		<p class="notice offline-unavailable">
			{t('offline.unavailable')}
			<a href="/" data-sveltekit-reload>{t('offline.backHome')}</a>
		</p>
	{:else if current.folders.length === 0 && current.books.length === 0}
		<p class="notice">{t('folder.empty')}</p>
	{:else}
		<LibraryBrowser scope={rel} only={connected ? undefined : downloaded} />
	{/if}
</div>
