<script lang="ts">
	import { page } from '$app/state';
	import { browser } from '$app/environment';
	import { onMount, tick } from 'svelte';
	import Avatar from '$lib/components/Avatar.svelte';
	import { childFolders, folderUrl, matchesWords } from '$lib/catalog';
	import { displayName, logout, type Session } from '$lib/auth';
	import { library } from '$lib/library.svelte';
	import { LOCALES, chooseLocale, formatNumber, locale, t } from '$lib/i18n/state.svelte';
	import { rememberAdminOpen } from '$lib/nav-prefs';
	import { anomalyCount } from '$lib/anomalies';
	import { offline } from '$lib/offline/store.svelte';
	import { sync } from '$lib/offline/sync.svelte';

	const REPOSITORY = 'https://github.com/Remi-Petit/easybook';

	// Un dossier de premier niveau de `books/` est une **catégorie**. Hors
	// connexion, seules celles qui ont un livre téléchargé mènent quelque part.
	const downloaded = $derived(offline.items.map((item) => item.rel));
	const categories = $derived(
		childFolders(library.folders, '').filter(
			(category) =>
				sync.online ||
				downloaded.some((rel) => rel.startsWith(`${category.rel}/`))
		)
	);

	/** Nombre d'anomalies du catalogue : la pastille du lien « Anomalies ». */
	const anomalyTotal = $derived(anomalyCount(library.books));

	/** Filtre de la liste des bibliothèques, ouvert par la loupe du titre. */
	let librarySearch = $state(false);
	let libraryFilter = $state('');
	let libraryInput = $state<HTMLInputElement>();
	const filtering = $derived(libraryFilter.trim());
	const listedCategories = $derived(
		filtering ? categories.filter((category) => matchesWords(category.name, filtering)) : categories
	);

	async function toggleLibrarySearch() {
		librarySearch = !librarySearch;
		if (librarySearch) {
			await tick();
			libraryInput?.focus();
		} else {
			libraryFilter = '';
		}
	}

	const path = $derived(decodeURIComponent(page.url.pathname));

	const session = $derived(page.data.session as Session | undefined);
	const user = $derived(session?.user ?? null);
	// Sans comptes (`auth.enabled: false`), l'administration reste ouverte à tous.
	const isAdmin = $derived(!session?.enabled || user?.role === 'admin');

	/**
	 * Les pages d'administration se plient : elles ne servent pas à tous les
	 * visiteurs. Tant qu'aucun choix n'est fait (pas de cookie), l'écran décide :
	 * dépliées sur un grand écran, repliées en dessous. Un clic fixe le choix.
	 *
	 * Même seuil que la barre d'onglets : sur téléphone et tablette (≤ 1024 px),
	 * l'administration est une **page** de la barre du bas, pas un accordéon.
	 */
	const WIDE = '(min-width: 1025px)';
	let adminChoice = $state<boolean | null>(page.data.adminOpen);
	let wide = $state(browser ? window.matchMedia(WIDE).matches : true);
	const adminOpen = $derived(adminChoice ?? wide);

	onMount(() => {
		const media = window.matchMedia(WIDE);
		const sync = () => (wide = media.matches);
		sync();
		media.addEventListener('change', sync);
		return () => media.removeEventListener('change', sync);
	});

	function toggleAdmin() {
		const next = !adminOpen;
		adminChoice = next;
		rememberAdminOpen(next);
	}

	/** Une catégorie reste active sur ses sous-dossiers (`/folder/A/B`). */
	function active(href: string): boolean {
		const target = decodeURIComponent(href);
		return path === target || path.startsWith(`${target}/`);
	}
</script>

<aside class="sidebar">
	<div class="sidebar-bar">
		<div class="brand">
			<a class="mark" href="/">easybook</a>
			<span class="tagline">{t('brand.tagline')}</span>
		</div>

		<!-- Écrans étroits : la barre latérale n'est plus qu'un bandeau, la
		     langue et la déconnexion restent accessibles ici (le reste vit dans
		     les onglets du bas). -->
		<div class="bar-lang">
			<select
				id="easybook-locale-bar"
				value={locale()}
				title={t('language.choose')}
				aria-label={t('language.label')}
				onchange={(event) => chooseLocale(event.currentTarget.value)}
			>
				{#each LOCALES as entry (entry.code)}
					<option value={entry.code}>{entry.name}</option>
				{/each}
			</select>

			{#if user}
				<button
					type="button"
					class="bar-logout"
					onclick={logout}
					aria-label={t('nav.logout')}
					title={t('nav.logout')}
				>
					<svg
						width="18"
						height="18"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="1.8"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
						<path d="M16 17l5-5-5-5" />
						<path d="M21 12H9" />
					</svg>
				</button>
			{/if}
		</div>
	</div>

	<div class="sidebar-panel" id="sidebar-panel">
		<nav aria-label={t('nav.label')}>
			<a
				class="nav-item"
				href="/"
				aria-current={path === '/' ? 'page' : undefined}
				data-sveltekit-reload={sync.online ? undefined : ''}
			>
				<svg
					class="nav-icon"
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="1.8"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
				>
					<path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" />
				</svg>
				<span class="name">{t('nav.home')}</span>
			</a>

			<p class="nav-section">
				<svg
					class="nav-icon"
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="1.8"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
				>
					<path d="M5 4.5h4V20H5z" />
					<path d="M10 4.5h4V20h-4z" />
					<path d="M15.5 6.2l3.5 1-3.2 11.8-3.5-1z" />
				</svg>
				<span class="nav-label">{t('nav.library')}</span>
				<button
					type="button"
					class="nav-search"
					aria-expanded={librarySearch}
					aria-controls="sidebar-library-search"
					aria-label={t('nav.search')}
					title={t('nav.search')}
					onclick={toggleLibrarySearch}
				>
					<svg
						width="14"
						height="14"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="1.8"
						stroke-linecap="round"
						aria-hidden="true"
					>
						<circle cx="11" cy="11" r="6.5" />
						<path d="M16 16l4.5 4.5" />
					</svg>
				</button>
			</p>

			{#if librarySearch}
				<label class="nav-search-field" id="sidebar-library-search">
					<input
						bind:this={libraryInput}
						bind:value={libraryFilter}
						type="search"
						autocomplete="off"
						placeholder={t('nav.searchPlaceholder')}
						aria-label={t('nav.search')}
						onkeydown={(event) => event.key === 'Escape' && toggleLibrarySearch()}
					/>
				</label>
			{/if}

			<!-- Seule cette liste défile : l'administration et le pied de la barre
			     restent visibles, même avec beaucoup de bibliothèques. -->
			<div class="nav-scroll">
				{#if listedCategories.length > 0}
					{#each listedCategories as category (category.rel)}
						<a
							class="nav-item"
							href={folderUrl(category.rel)}
							aria-current={active(folderUrl(category.rel)) ? 'page' : undefined}
							title={category.name}
							data-sveltekit-reload={sync.online ? undefined : ''}
						>
							<span class="name">{category.name}</span>
							<span class="nav-count">{category.count}</span>
						</a>
					{/each}
				{:else if filtering}
					<p class="nav-empty">{t('nav.noMatch', { query: filtering })}</p>
				{:else if library.status !== 'connecting'}
					<p class="nav-empty">{t('nav.empty')}</p>
				{/if}
			</div>

			<a
				class="nav-item"
				href="/offline"
				aria-current={active('/offline') ? 'page' : undefined}
				title={t('nav.offline')}
				data-sveltekit-reload={sync.online ? undefined : ''}
			>
				<svg
					class="nav-icon"
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="1.8"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
				>
					<path d="M12 4v10m0 0 4-4m-4 4-4-4" />
					<path d="M4 19h16" />
				</svg>
				<span class="name">{t('nav.offline')}</span>
				{#if offline.items.length > 0}
					<span class="nav-count">{offline.items.length}</span>
				{/if}
			</a>

			{#if isAdmin && sync.online}
				<button
					type="button"
					class="nav-section nav-toggle"
					aria-expanded={adminOpen}
					aria-controls="sidebar-admin"
					onclick={toggleAdmin}
				>
					<span class="nav-section-label">
						<svg
							class="nav-icon"
							width="16"
							height="16"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="1.8"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<path d="M12 3.5 19 6v5.5c0 4.6-3 7.6-7 9-4-1.4-7-4.4-7-9V6z" />
							<path d="M9 12l2 2 4-4" />
						</svg>
						<span class="nav-label">{t('nav.admin')}</span>
					</span>
					<svg
						class="nav-chevron"
						width="12"
						height="12"
						viewBox="0 0 12 12"
						fill="none"
						stroke="currentColor"
						stroke-width="1.6"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path d="M3 4.5l3 3 3-3" />
					</svg>
				</button>
				<div id="sidebar-admin" hidden={!adminOpen}>
					{#if user}
						<a
							class="nav-item"
							href="/admin/users"
							aria-current={active('/admin/users') ? 'page' : undefined}
						>
							<span class="name">{t('nav.users')}</span>
						</a>
					{/if}
					<a
						class="nav-item"
						href="/admin/performance"
						aria-current={active('/admin/performance') ? 'page' : undefined}
					>
						<span class="name">{t('nav.performance')}</span>
					</a>
					<a
						class="nav-item"
						href="/admin/library/stats"
						aria-current={active('/admin/library/stats') ? 'page' : undefined}
					>
						<span class="name">{t('nav.stats')}</span>
					</a>
					<a
						class="nav-item"
						href="/admin/library/anomalies"
						aria-current={active('/admin/library/anomalies') ? 'page' : undefined}
					>
						<span class="name">{t('nav.anomalies')}</span>
					{#if anomalyTotal > 0}
						<span
							class="nav-badge"
							title={t('nav.anomalies.count', { count: anomalyTotal })}
							aria-label={t('nav.anomalies.count', { count: anomalyTotal })}
						>
							<svg
								width="11"
								height="11"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
								aria-hidden="true"
							>
								<path d="M12 4 2.5 20h19z" />
								<path d="M12 10v3.5" />
								<path d="M12 17h.01" />
							</svg>
							{formatNumber(anomalyTotal)}
						</span>
					{/if}
					</a>
				</div>
			{/if}
		</nav>

		<div class="sidebar-bottom">
			<div class="sidebar-foot">
				<span class="status" data-status={library.status}>
					<span class="dot"></span>
					{#if library.status === 'live'}
						{t('status.live')}
					{:else if library.status === 'connecting'}
						{t('status.connecting')}
					{:else}
						{t('status.offline')}
					{/if}
				</span>
				<span class="nav-count">{library.total}</span>
			</div>

			<div class="sidebar-meta">
				<span class="version">v{__APP_VERSION__}</span>
				<a
					class="repo-link"
					href={REPOSITORY}
					target="_blank"
					rel="noopener noreferrer"
					aria-label={t('nav.repository')}
					title={t('nav.repository')}
				>
					<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
						<path
							d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"
						/>
					</svg>
				</a>
			</div>

			<div class="sidebar-lang">
				<label for="easybook-locale">{t('language.label')}</label>
				<select
					id="easybook-locale"
					value={locale()}
					title={t('language.choose')}
					onchange={(event) => chooseLocale(event.currentTarget.value)}
				>
					{#each LOCALES as entry (entry.code)}
						<option value={entry.code}>{entry.name}</option>
					{/each}
				</select>
			</div>

			{#if user}
				<div class="sidebar-user">
					<a
						class="user-link"
						href="/account"
						aria-current={active('/account') ? 'page' : undefined}
						title={t('nav.account')}
					>
						<Avatar seed={user.id} size={34} />
						<span class="user-text">
							<span class="user-name">{displayName(user)}</span>
							<span class="user-role">{t(`account.role.${user.role}`)}</span>
						</span>
					</a>
					<button
						type="button"
						class="sign-out"
						onclick={logout}
						aria-label={t('nav.logout')}
						title={t('nav.logout')}
					>
						<svg
							width="16"
							height="16"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="1.8"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
							<path d="M16 17l5-5-5-5" />
							<path d="M21 12H9" />
						</svg>
					</button>
				</div>
			{/if}
		</div>
	</div>
</aside>
