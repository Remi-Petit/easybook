<script lang="ts">
	import { page } from '$app/state';
	import { t } from '$lib/i18n/state.svelte';
	import { sync } from '$lib/offline/sync.svelte';
	import type { Session } from '$lib/auth';

	/**
	 * La barre d'onglets des écrans étroits (téléphone, tablette) : quatre
	 * destinations, toujours sous le pouce, à la manière d'une application.
	 * Sur grand écran, elle disparaît au profit de la barre latérale.
	 */

	const path = $derived(decodeURIComponent(page.url.pathname));

	const session = $derived(page.data.session as Session | undefined);
	const user = $derived(session?.user ?? null);
	// Sans comptes (`auth.enabled: false`), l'administration reste ouverte à tous.
	const isAdmin = $derived(!session?.enabled || user?.role === 'admin');

	/**
	 * L'onglet Administration mène à sa première page disponible : les comptes
	 * quand il y en a, les performances sinon.
	 */
	const adminHref = $derived(user ? '/admin/users' : '/admin/performance');

	/** Un onglet reste allumé sur ses sous-pages (`/folder/A`, `/admin/…`). */
	function active(href: string): boolean {
		const target = decodeURIComponent(href);
		return path === target || path.startsWith(`${target}/`);
	}
</script>

<nav class="bottom-nav" aria-label={t('nav.label')}>
	<a
		class="bottom-tab"
		href="/"
		aria-current={path === '/' ? 'page' : undefined}
		data-sveltekit-reload={sync.online ? undefined : ''}
	>
		<svg
			width="22"
			height="22"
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
		<span>{t('nav.home')}</span>
	</a>

	<a
		class="bottom-tab"
		href="/library"
		aria-current={active('/library') ? 'page' : undefined}
		data-sveltekit-reload={sync.online ? undefined : ''}
	>
		<svg
			width="22"
			height="22"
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
		<span>{t('nav.library')}</span>
	</a>

	{#if isAdmin}
		<a
			class="bottom-tab"
			href={adminHref}
			aria-current={active('/admin') ? 'page' : undefined}
			data-sveltekit-reload={sync.online ? undefined : ''}
		>
			<svg
				width="22"
				height="22"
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
			<span>{t('nav.admin')}</span>
		</a>
	{/if}

	{#if user}
		<a
			class="bottom-tab"
			href="/account"
			aria-current={active('/account') ? 'page' : undefined}
			data-sveltekit-reload={sync.online ? undefined : ''}
		>
			<svg
				width="22"
				height="22"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="1.8"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
			>
				<circle cx="12" cy="8.5" r="3.5" />
				<path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6" />
			</svg>
			<span>{t('nav.account')}</span>
		</a>
	{/if}
</nav>
