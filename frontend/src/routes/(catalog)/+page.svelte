<script lang="ts">
	import Add from '$lib/components/Add.svelte';
	import BookCard from '$lib/components/BookCard.svelte';
	import Rail from '$lib/components/Rail.svelte';
	import { folderUrl, noveltyRails } from '$lib/catalog';
	import { library, reload } from '$lib/library.svelte';
	import { inProgress } from '$lib/progress';
	import { reading } from '$lib/reading.svelte';
	import { t } from '$lib/i18n/state.svelte';

	/** Books per novelty line: one screenful, the rest scrolls sideways. */
	const NOVELTIES = 20;

	/**
	 * Les lectures en cours, du plus récent au plus ancien, dans l'ordre du
	 * serveur — un livre retiré du dossier disparaît de la rangée.
	 */
	const continuing = $derived(
		inProgress(reading.items, reading.current).flatMap((entry) => {
			const book = library.books.find((candidate) => candidate.rel === entry.book);
			return book ? [book] : [];
		})
	);

	/** Une ligne de nouveautés par catégorie : ses livres les plus récents. */
	const novelties = $derived(noveltyRails(library.folders, library.books, NOVELTIES));
</script>

<svelte:head>
	<title>{t('home.title')} · easybook</title>
</svelte:head>

<div class="page">
	<section class="intro">
		<div class="intro-head">
			<h1>{t('home.title')}</h1>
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
			<button onclick={() => reload()}>{t('home.retry')}</button>
		</p>
	{:else if library.books.length === 0}
		<p class="notice">
			{t('home.emptyBefore')} <code>books/</code> {t('home.emptyAfter')}
		</p>
	{:else}
		<!-- L'accueil ne garde que le fil du moment : ce qu'on est en train de
		     lire, puis les nouveautés catégorie par catégorie. Le catalogue
		     complet (recherche, filtres, séries, livres) vit sur `/library`. -->
		{#if continuing.length > 0}
			<!-- Une seule ligne : le plus récent à gauche, le reste au défilement. -->
			<section class="group">
				<h2>
					{t('home.continue')}
					<span class="count">{continuing.length}</span>
				</h2>
				<Rail label={t('home.continue')}>
					{#each continuing as book (book.rel)}
						<BookCard {book} />
					{/each}
				</Rail>
			</section>
		{/if}

		<!-- Les nouveautés, catégorie par catégorie : le titre mène à la
		     catégorie entière, la ligne s'arrête à `NOVELTIES`. -->
		{#each novelties as rail (rail.folder.rel)}
			<section class="group">
				<h2>
					<a href={folderUrl(rail.folder.rel)}>{rail.folder.name}</a>
					<span class="count">{rail.books.length}</span>
				</h2>
				<Rail label={rail.folder.name}>
					{#each rail.books as book (book.rel)}
						<BookCard {book} />
					{/each}
				</Rail>
			</section>
		{/each}

		<p class="browse">
			<a class="browse-link" href="/library">{t('home.browse')}</a>
			<!-- Écrans étroits : « Hors ligne » n'a pas d'onglet, il vit ici. -->
			<a class="browse-link offline-link" href="/offline">{t('nav.offline')}</a>
		</p>
	{/if}
</div>
