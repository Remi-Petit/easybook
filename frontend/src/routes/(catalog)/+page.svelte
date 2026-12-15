<script lang="ts">
	import Add from '$lib/components/Add.svelte';
	import BookCard from '$lib/components/BookCard.svelte';
	import FolderCard from '$lib/components/FolderCard.svelte';
	import LibraryBrowser from '$lib/components/LibraryBrowser.svelte';
	import Rail from '$lib/components/Rail.svelte';
	import { folderUrl, noveltyRails } from '$lib/catalog';
	import { library, reload } from '$lib/library.svelte';
	import { offline } from '$lib/offline/store.svelte';
	import { sync } from '$lib/offline/sync.svelte';
	import { offlineBooks, offlinePreview } from '$lib/offline/view';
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

	// Un serveur injoignable compte comme hors ligne, même si le navigateur
	// reste connecté au Wi-Fi : sa WebSocket est tombée, donc les livres non
	// téléchargés ne s'ouvriront pas.
	const connected = $derived(sync.online && library.status !== 'offline');

	// Hors connexion, l'accueil ne montre **que** ce qui est lisible sur
	// l'appareil : les séries dont plusieurs tomes sont téléchargés, puis les
	// livres seuls.
	const localBooks = $derived(offlineBooks(library.books, offline.items));
	const local = $derived(offlinePreview(library.books, library.folders, offline.items));

	/** Couverture d'une série hors ligne : un de ses tomes présents. */
	function localPreview(rel: string) {
		return localBooks.find((book) => book.rel.startsWith(`${rel}/`));
	}
</script>

<svelte:head>
	<title>{t('home.title')} · easybook</title>
</svelte:head>

<div class="page">
	<section class="intro">
		<div class="intro-head">
			<h1>{t('home.title')}</h1>
			{#if connected}
				<Add folder="" />
			{/if}
		</div>
		{#if connected}
			<p>
				{t('books.count', { count: library.total })}
				· {t('home.in')} <code>books/</code>, {t('home.live')}
			</p>
		{:else}
			<p>{t('offline.localIntro', { count: offline.items.length })}</p>
		{/if}
	</section>

	{#if !connected}
		{#if offline.items.length === 0}
			<p class="notice">
				{t('offline.homeEmpty')}
				<a href="/offline" data-sveltekit-reload>{t('offline.title')}</a>
			</p>
		{:else}
			<section class="group">
				<h2>
					{t('offline.local')}
					<span class="count">{offline.items.length}</span>
				</h2>

				{#if local.series.length > 0}
					<div class="grid">
						{#each local.series as folder (folder.rel)}
							<FolderCard {folder} preview={localPreview(folder.rel)} />
						{/each}
					</div>
				{/if}

				{#if local.books.length > 0}
					<div class="grid">
						{#each local.books as book (book.rel)}
							<BookCard {book} />
						{/each}
					</div>
				{/if}

				<a class="offline-more" href="/offline" data-sveltekit-reload>
					{t('offline.seeAll')}
				</a>
			</section>
		{/if}
	{:else if library.error && library.books.length === 0}
		<p class="notice">
			{t('home.error', { error: library.error })}
			<button onclick={() => reload()}>{t('home.retry')}</button>
		</p>
	{:else if library.books.length === 0}
		<p class="notice">
			{t('home.emptyBefore')} <code>books/</code> {t('home.emptyAfter')}
		</p>
	{:else}
		<!-- La barre de recherche et les filtres du catalogue, posés sur l'accueil.
		     Tant qu'on ne cherche rien, `lead` garde le fil du moment (poursuite
		     de lecture, nouveautés par catégorie) ; dès qu'une recherche ou un
		     filtre est actif, seuls les résultats restent. -->
		{#snippet lead()}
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
		{/snippet}

		<LibraryBrowser scope="" categories browse={false} {lead} />

		<p class="browse-links">
			<a class="browse-link" href="/library">{t('home.browse')}</a>
			<!-- Écrans étroits : « Hors ligne » n'a pas d'onglet, il vit ici. -->
			<a class="browse-link offline-link" href="/offline">{t('nav.offline')}</a>
		</p>
	{/if}
</div>
