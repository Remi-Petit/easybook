<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { chapterUrl, type BookDetail } from '$lib/api';
	import { t } from '$lib/i18n/state.svelte';
	import { errorText } from '$lib/problems';
	import { flushPositions, reportPosition } from '$lib/progress';
	import { imagePageOf, readerDocument, type ImagePage } from './epub-page';
	import { readingZone, type Zone } from './zones';
	import { watchSwipes } from './swipe';
	import { arrowStep, isEditable, isPlainKey, shortcutAction } from './shortcuts';

	let {
		rel,
		detail,
		chrome = true,
		onToggleChrome = () => {},
		onNextBook,
		onPreviousBook
	}: {
		rel: string;
		detail: BookDetail;
		chrome?: boolean;
		onToggleChrome?: () => void;
		/** Appui « suivant » au-delà du dernier chapitre : le lecteur propose le
		 *  tome suivant (absent = pas de tome, flèche désactivée). */
		onNextBook?: () => void;
		/** Appui « précédent » avant le premier chapitre. */
		onPreviousBook?: () => void;
	} = $props();

	const chapters = $derived(detail.chapters ?? []);
	const storageKey = $derived(`easybook:chapter:${rel}`);

	let index = $state(0);
	let html = $state('');
	/** Page en image seule : elle occupe tout l'écran, comme une planche CBZ. */
	let image = $state<ImagePage | null>(null);
	let error = $state<string | null>(null);
	/** Sommaire ouvert (écrans étroits : il reste masqué tant qu'on ne le demande pas). */
	let tocOpen = $state(false);
	/** Zone de lecture : c'est elle qui défile, pas la page. */
	let stage = $state<HTMLElement | null>(null);
	/** Document du chapitre texte, isolé des styles de l'application. */
	let frame = $state<HTMLIFrameElement | null>(null);
	let frameCleanup: (() => void) | null = null;

	const atStart = $derived(index <= 0);
	const atEnd = $derived(index >= chapters.length - 1);

	// Revenir au catalogue est une navigation **interne** : ni `pagehide` ni
	// changement de visibilité. Le dernier chapitre doit donc partir maintenant.
	onDestroy(() => flushPositions());

	function go(target: number) {
		// Au-delà du livre : c'est un tome voisin que l'on demande.
		if (target < 0) return onPreviousBook?.();
		if (target >= chapters.length) return onNextBook?.();
		index = target;
	}

	function remember(target: number) {
		try {
			localStorage.setItem(storageKey, String(target));
		} catch {
			// Mode navigation privée : la reprise de lecture est un confort.
		}
		// L'historique suit la lecture ; l'envoi est groupé (voir `$lib/progress`).
		reportPosition(rel, target, chapters.length);
	}

	/** Applique le geste de lecture : chapitre voisin ou barres masquées. */
	function applyZone(zone: Zone | null) {
		if (zone === 'previous') go(index - 1);
		else if (zone === 'next') go(index + 1);
		else if (zone === 'toggle') onToggleChrome();
	}

	function onStageClick(event: MouseEvent) {
		if (tocOpen) {
			tocOpen = false;
			return;
		}
		const selection = window.getSelection();
		applyZone(readingZone(event, selection !== null && !selection.isCollapsed));
	}

	function stepSwipe(step: 'next' | 'previous') {
		if (tocOpen) {
			tocOpen = false;
			return;
		}
		go(step === 'next' ? index + 1 : index - 1);
	}

	// Écouteur posé à la main : la zone de lecture n'est pas un bouton, et le
	// clavier a déjà ses commandes (flèches, Échap).
	$effect(() => {
		const host = stage;
		if (!host) return;
		const handler = (event: MouseEvent) => onStageClick(event);
		host.addEventListener('click', handler);
		// Balayage : le chapitre suivant ou précédent, et le tome voisin au-delà.
		const stop = watchSwipes(host, stepSwipe);
		return () => {
			host.removeEventListener('click', handler);
			stop();
		};
	});

	function cleanupFrame() {
		frameCleanup?.();
		frameCleanup = null;
	}

	/** Branche les gestes de lecture dans le document EPUB isolé. */
	function bindFrame() {
		cleanupFrame();
		const iframe = frame;
		const doc = iframe?.contentDocument;
		const win = iframe?.contentWindow;
		if (!iframe || !doc || !win) return;

		const onClick = (event: MouseEvent) => {
			if (tocOpen) {
				tocOpen = false;
				return;
			}
			const rect = iframe.getBoundingClientRect();
			const selection = win.getSelection();
			const zone = readingZone(
				{
					button: event.button,
					clientX: event.clientX + rect.left,
					target: event.target,
					currentTarget: iframe
				},
				selection !== null && !selection.isCollapsed
			);
			applyZone(zone);
		};
		doc.addEventListener('click', onClick);
		doc.addEventListener('keydown', handleKey);
		const stop = watchSwipes(doc.documentElement, stepSwipe);
		frameCleanup = () => {
			doc.removeEventListener('click', onClick);
			doc.removeEventListener('keydown', handleKey);
			stop();
		};
	}

	// Un changement de chapitre ou de document démonte le cadre : ses écouteurs
	// ne doivent pas survivre.
	$effect(() => {
		void html;
		void image;
		void frame;
		return () => cleanupFrame();
	});

	function handleKey(event: KeyboardEvent) {
		if (event.defaultPrevented || !isPlainKey(event) || isEditable(event.target)) return;
		// Une boîte ouverte (aide, réglages) garde le clavier.
		if (document.querySelector('dialog[open]')) return;

		// Les chapitres suivent le texte : la touche de gauche recule toujours.
		const step = arrowStep(event.key, false);
		if (step) {
			event.preventDefault();
			go(step === 'next' ? index + 1 : index - 1);
			return;
		}

		switch (shortcutAction(event.key)) {
			case 'first':
				event.preventDefault();
				go(0);
				break;
			case 'last':
				event.preventDefault();
				go(chapters.length - 1);
				break;
			// T : le sommaire (ses vignettes, en bande dessinée).
			case 'thumbs':
				if (!chrome) onToggleChrome();
				tocOpen = !tocOpen;
				break;
		}
	}

	onMount(() => {
		// Reprise : la position du serveur prime (elle peut venir d'un autre
		// appareil), sinon on rouvre le livre là où on l'avait laissé.
		let start = 0;
		try {
			const saved = Number(localStorage.getItem(storageKey));
			if (Number.isInteger(saved) && saved >= 0 && saved < chapters.length) start = saved;
		} catch {
			// Rien à restaurer.
		}
		const server = detail.progress?.page;
		index =
			typeof server === 'number' && Number.isInteger(server) && server >= 0 && server < chapters.length
				? server
				: start;

		window.addEventListener('keydown', handleKey);
		return () => window.removeEventListener('keydown', handleKey);
	});

	// Chaque changement de chapitre déclenche une lecture ; une réponse arrivée
	// en retard (chapitre déjà quitté) est ignorée.
	$effect(() => {
		const target = index;
		let cancelled = false;
		error = null;
		image = null;

		fetch(chapterUrl(rel, target))
			.then(async (response) => {
				if (!response.ok) {
					throw new Error(await errorText(response));
				}
				return response.text();
			})
			.then((text) => {
				if (cancelled) return;
				image = imagePageOf(text);
				html = readerDocument(text);
				remember(target);
				stage?.scrollTo({ top: 0 });
			})
			.catch((cause) => {
				if (!cancelled) {
					html = '';
					image = null;
					error = cause instanceof Error ? cause.message : String(cause);
				}
			});

		return () => {
			cancelled = true;
		};
	});
</script>

<div class="reader-body">
	{#if chrome}
		<aside class="toc" data-open={tocOpen}>
			<h2>{t('reader.chapters')}</h2>
			{#each chapters as chapter (chapter.index)}
				<button
					aria-current={chapter.index === index}
					onclick={() => {
						go(chapter.index);
						tocOpen = false;
					}}
				>
					{chapter.title}
				</button>
			{/each}
		</aside>
	{/if}

	<div class="stage">
		<div class="viewport" bind:this={stage}>
			{#if error}
				<div class="state">
					<div>
						<strong>{t('reader.chapterError')}</strong>
						{error}
					</div>
				</div>
			{:else if html}
				{#if image}
					<div class="epub-image-page">
						<img src={image.src} alt={image.alt} />
					</div>
				{:else}
					<iframe
						class="epub-frame"
						title={chapters[index]?.title ?? ''}
						sandbox="allow-same-origin"
						bind:this={frame}
						srcdoc={html}
						onload={bindFrame}
					></iframe>
				{/if}
			{:else}
				<div class="state">{t('reader.loadingChapter')}</div>
			{/if}
		</div>

		{#if chrome}
			<nav class="pager">
				<button
					class="toc-btn"
					aria-expanded={tocOpen}
					aria-label={t('reader.chapters')}
					onclick={() => (tocOpen = !tocOpen)}
				>
					<span aria-hidden="true">☰</span>
				</button>
				<button disabled={atStart && !onPreviousBook} aria-label={t('reader.previous')} onclick={() => go(index - 1)}>
					<span aria-hidden="true">←</span><span class="label">{t('reader.previous')}</span>
				</button>
				<span class="pager-pos">{index + 1} / {chapters.length}</span>
				<button disabled={atEnd && !onNextBook} aria-label={t('reader.next')} onclick={() => go(index + 1)}>
					<span class="label">{t('reader.next')}</span><span aria-hidden="true">→</span>
				</button>
			</nav>
		{/if}
	</div>
</div>
