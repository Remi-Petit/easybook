/// <reference lib="webworker" />
// Service worker d'easybook : application installable et lecture hors ligne.
//
// Trois caches, trois rôles :
//
//   easybook-shell-<version>  la coquille : fichiers compilés, ressources
//                             statiques (pdf.js compris) et les pages `/` et
//                             `/offline`. Remplacé à chaque version.
//   easybook-pages            les pages HTML déjà visitées (repli hors ligne).
//   easybook-media            les réponses d'API vues en ligne (catalogue,
//                             couvertures, planches, chapitres) : c'est ce qui
//                             permet de rouvrir un livre sans réseau.
//   easybook-offline          les livres **téléchargés** explicitement. Vidé
//                             seulement par l'utilisateur (`/offline`).
//
// Le téléchargement lui-même est fait par `$lib/offline/store.svelte.ts`, qui
// range les réponses dans `easybook-offline` ; ici on ne fait que les servir.
// C'est ce qui rend un livre téléchargé lisible même si le serveur répond
// encore (le cache local passe avant le réseau).

import { build, files, version } from '$service-worker';
import {
	archiveEntries,
	comicPages,
	contentType,
	findEntry,
	imageType,
	readArchiveEntry,
	readComicPage,
	type ArchiveBytes,
	type ArchiveEntry,
	type ComicPage
} from '$lib/offline/archive';
import { dirOf, rewriteCss, rewriteHtml } from '$lib/offline/rewrite';

const sw = globalThis as unknown as ServiceWorkerGlobalScope;

const SHELL = `easybook-shell-${version}`;
const PAGES = 'easybook-pages';
const MEDIA = 'easybook-media';
const OFFLINE = 'easybook-offline';

/** Pages de l'interface mises de côté dès l'installation. */
const SHELL_PAGES = ['/', '/offline'];

/**
 * Fichiers compilés et statiques. Ils portent une empreinte (ou changent avec la
 * version) : les précacher rend le premier écran disponible hors ligne.
 */
const PRECACHE = [...new Set([...build, ...files])];

/** Au-delà, les plus anciennes entrées sont oubliées (ordre d'insertion). */
const MAX_PAGES = 60;
const MAX_MEDIA = 600;

/** Archives CBZ ouvertes en mémoire (références de `Blob`, pas les octets). */
type LoadedComic = { blob: Blob; pages: ComicPage[] };
const loadedComics = new Map<string, Promise<LoadedComic>>();
const MAX_LOADED_COMICS = 2;
/** Archives EPUB ouvertes en mémoire (fichier + index des entrées). */
type LoadedEpub = { blob: Blob; entries: ArchiveEntry[] };
const loadedEpubs = new Map<string, Promise<LoadedEpub>>();
const MAX_LOADED_EPUBS = 2;
/** Quelques planches déjà extraites : préchargement et image demandent la même. */
const pageBytes = new Map<string, ArchiveBytes>();
const MAX_PAGE_BYTES = 24;
/** Quelques entrées EPUB déjà extraites (chapitres, images, styles). */
const epubBytes = new Map<string, ArchiveBytes>();
const MAX_EPUB_BYTES = 64;

// ── Installation / activation ───────────────────────────────────────────────

sw.addEventListener('install', (event) => {
	event.waitUntil(
		(async () => {
			const shell = await caches.open(SHELL);
			await shell.addAll(PRECACHE);
			await precachePages();
			await sw.skipWaiting();
		})()
	);
});

/**
 * Met de côté les pages de la coquille (`/`, `/offline`).
 *
 * À l'installation, l'utilisateur est encore sur `/login` : les deux pages
 * répondent par une redirection, qu'on refuse de cacher. L'application
 * redemande ce passage une fois la session ouverte (`PRECACHE_PAGES`), sans
 * quoi `/offline` reste injoignable hors connexion pour qui ne l'a jamais
 * visitée en ligne.
 */
async function precachePages(): Promise<void> {
	const shell = await caches.open(SHELL);
	await Promise.all(
		SHELL_PAGES.map(async (url) => {
			try {
				const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
				// Une redirection vers /login (session expirée) n'est pas la page voulue.
				if (response.ok && !response.redirected) await shell.put(url, response);
			} catch {
				// Hors ligne pendant l'installation : les pages seront recachées à la visite.
			}
		})
	);
}

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			const names = await caches.keys();
			await Promise.all(
				names
					.filter((name) => name.startsWith('easybook-shell-') && name !== SHELL)
					.map((name) => caches.delete(name))
			);
			await sw.clients.claim();
		})()
	);
});

sw.addEventListener('message', (event) => {
	const type = (event.data as { type?: string } | null)?.type;
	if (type === 'SKIP_WAITING') {
		void sw.skipWaiting();
		return;
	}
	// Un téléchargement a été ajouté ou retiré : les archives gardées en
	// mémoire ne doivent pas survivre à sa suppression.
	if (type === 'FORGET_OFFLINE') {
		loadedComics.clear();
		loadedEpubs.clear();
		pageBytes.clear();
		epubBytes.clear();
		return;
	}
	// Une session vient de s'ouvrir : les pages de la coquille peuvent enfin
	// être mises de côté (voir `precachePages`).
	if (type === 'PRECACHE_PAGES') event.waitUntil(precachePages());
});

// ── Interception ────────────────────────────────────────────────────────────

sw.addEventListener('fetch', (event) => {
	const request = event.request;
	if (request.method !== 'GET') return;
	const url = new URL(request.url);
	// Une seule origine : l'API et l'interface sont servies par le même hôte.
	if (url.origin !== sw.location.origin) return;
	if (url.pathname === '/ws') return;

	event.respondWith(respond(request, url));
});

async function respond(request: Request, url: URL): Promise<Response> {
	if (url.pathname.startsWith('/api/')) return api(request, url);
	if (isDataRequest(url)) return data(request, url);
	if (request.mode === 'navigate') return navigation(request, url);
	return asset(request, url);
}

// ── Fichiers statiques ──────────────────────────────────────────────────────

async function asset(request: Request, url: URL): Promise<Response> {
	const shell = await caches.open(SHELL);
	const cached = await shell.match(url.pathname);
	if (cached) return cached;
	return fetch(request);
}

// ── Navigation (HTML) ───────────────────────────────────────────────────────

async function navigation(request: Request, url: URL): Promise<Response> {
	const key = url.pathname;
	try {
		const response = await fetch(request);
		if (response.ok && !response.redirected) {
			const pages = await caches.open(PAGES);
			await pages.put(key, response.clone());
			await trim(pages, MAX_PAGES);
		}
		return response;
	} catch {
		// 1. la page exacte déjà visitée (ou téléchargée) ;
		for (const name of [PAGES, OFFLINE]) {
			const cached = await (await caches.open(name)).match(key);
			if (cached) return cached;
		}
		// 2. l'accueil ou la page « hors ligne », précachés à l'installation.
		//    Servir le HTML d'une **autre** adresse ici serait pire que rien :
		//    SvelteKit ne peut pas l'hydrater (URL et données ne se répondent
		//    pas) et la page resterait inerte. On redirige plutôt vers l'adresse
		//    de la page hors ligne, où le document est le bon.
		const shell = await caches.open(SHELL);
		const exact = await shell.match(key);
		if (exact) return exact;
		if (key !== '/offline' && (await shell.match('/offline'))) {
			return Response.redirect('/offline', 302);
		}
		// 3. `/offline` jamais mise de côté (page ouverte pour la première fois
		//    hors connexion) : l'accueil porte la section hors ligne, on y
		//    renvoie plutôt que de laisser une page morte.
		if (key !== '/' && (await (await caches.open(PAGES)).match('/'))) {
			return Response.redirect('/', 302);
		}
		return offlinePage();
	}
}

/**
 * Dernier recours : un petit document autonome (sans SvelteKit), quand même la
 * page hors ligne n'a pas pu être mise de côté (installation faite déconnecté).
 */
function offlinePage(): Response {
	const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Hors connexion · easybook</title>
<style>
	body { margin: 0; padding: 24px; background: #0f0f13; color: #ecebf2; font: 15px/1.5 system-ui, sans-serif; }
	h1 { font-size: 20px; }
	p { color: #a4a3ae; }
	a { color: #e0a54a; }
</style>
</head>
<body>
<h1>Page indisponible hors connexion</h1>
<p>Cette page n’a pas été mise en cache sur cet appareil.</p>
<p><em>This page is not available offline.</em></p>
<p><a href="/">Accueil</a> · <a href="/offline">Lecture hors ligne</a></p>
</body>
</html>`;
	return new Response(html, {
		headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }
	});
}

/** Les requêtes de données de SvelteKit (`/…/__data.json`). */
function isDataRequest(url: URL): boolean {
	return url.pathname.endsWith('__data.json');
}

/**
 * Données d'une navigation interne. La clé ignore `x-sveltekit-invalidated` :
 * le même contenu doit être retrouvé quelle que soit la raison du rechargement.
 */
async function data(request: Request, url: URL): Promise<Response> {
	const key = url.pathname;
	for (const name of [OFFLINE, MEDIA]) {
		const cached = await (await caches.open(name)).match(key);
		if (cached) return cached;
	}
	const response = await fetch(request);
	if (response.ok) {
		const media = await caches.open(MEDIA);
		await media.put(key, response.clone());
		await trim(media, MAX_MEDIA);
	}
	return response;
}

// ── API ─────────────────────────────────────────────────────────────────────

/**
 * Types de réponse :
 *
 * - **livres téléchargés** : le cache local passe toujours avant le réseau ;
 * - **catalogue et détails** : réseau d'abord (frais), cache sinon ;
 * - **médias versionnés** (couverture, planche) : cache d'abord, permanents ;
 * - **médias revalidés** (chapitre, ressource, fichier brut) : cache servi
 *   aussitôt, mis à jour en arrière-plan.
 */
async function api(request: Request, url: URL): Promise<Response> {
	const offline = await caches.open(OFFLINE);
	const downloaded = await matchOffline(offline, request, url);
	if (downloaded) return downloaded;

	const media = await caches.open(MEDIA);
	const cached = await matchMedia(media, request, url);

	if (url.pathname === '/api/page') {
		if (cached) return cached;
		// Hors connexion, la planche vient du CBZ téléchargé en entier. En ligne,
		// le serveur reste prioritaire : il réduit l'image à la largeur demandée.
		if (!sw.navigator.onLine) {
			const archived = await archivedPage(offline, url);
			if (archived) return archived;
		}
		try {
			const response = await fetch(request);
			if (response.ok) {
				await media.put(request, response.clone());
				await trim(media, MAX_MEDIA);
				return response;
			}
			return (await archivedPage(offline, url)) ?? response;
		} catch (error) {
			const archived = await archivedPage(offline, url);
			if (archived) return archived;
			throw error;
		}
	}
	if (url.pathname === '/api/cover') {
		if (cached) return cached;
		return networkFirst(request, media, null);
	}
	if (url.pathname === '/api/books' || url.pathname === '/api/book' || isSessionJson(url)) {
		return networkFirst(request, media, cached);
	}
	if (url.pathname === '/api/read/history' || url.pathname === '/api/read/pins') {
		return networkFirst(request, media, cached);
	}
	if (url.pathname === '/api/chapter' || url.pathname === '/api/asset') {
		// Un EPUB téléchargé est lu directement dans son archive locale : le
		// chapitre et ses ressources sont extraits et réécrits ici, sans serveur.
		// Sinon le réseau reste prioritaire (le HTML est réécrit côté backend),
		// avec le cache des réponses déjà vues comme repli.
		const archived = await archivedEpub(offline, url);
		if (archived) return archived;
		return networkFirst(request, media, cached);
	}
	if (url.pathname === '/api/raw') {
		// Réponse immédiate depuis le cache, rafraîchissement en coulisse.
		if (cached) {
			void refreshMedia(media, request);
			return cached;
		}
		return networkFirst(request, media, null);
	}
	// Tout le reste de l'API (administration, écritures lues en GET…) reste en ligne.
	return fetch(request);
}

function isSessionJson(url: URL): boolean {
	return url.pathname === '/api/auth/session';
}

async function networkFirst(
	request: Request,
	cache: Cache,
	cached: Response | null
): Promise<Response> {
	try {
		const response = await fetch(request);
		if (response.ok) {
			await cache.put(request, response.clone());
			await trim(cache, MAX_MEDIA);
		}
		return response;
	} catch (error) {
		if (cached) return cached;
		throw error;
	}
}

async function refreshMedia(cache: Cache, request: Request): Promise<void> {
	try {
		const response = await fetch(request);
		if (response.ok) await cache.put(request, response.clone());
	} catch {
		// Hors ligne : la version en cache reste la bonne.
	}
}

/**
 * Une planche est demandée avec une largeur (`w`) qui dépend de l'écran. Le
 * téléchargement n'en garde qu'une : à défaut de la largeur exacte, on sert la
 * planche du même livre et du même index, quelle que soit sa largeur.
 */
async function matchMedia(cache: Cache, request: Request, url: URL): Promise<Response | null> {
	const exact = await cache.match(request, { ignoreVary: true });
	if (exact) return exact;
	if (url.pathname !== '/api/page') return null;
	return matchPage(cache, url);
}

async function matchOffline(
	cache: Cache,
	request: Request,
	url: URL
): Promise<Response | null> {
	const exact = await cache.match(request, { ignoreVary: true });
	if (exact) return exact;
	if (url.pathname !== '/api/page') return null;
	return matchPage(cache, url);
}

/** Retrouve une planche par `path` + `index`, en ignorant la largeur `w`. */
async function matchPage(cache: Cache, url: URL): Promise<Response | null> {
	const path = url.searchParams.get('path');
	const index = url.searchParams.get('index');
	if (path === null || index === null) return null;
	const keys = await cache.keys();
	for (const key of keys) {
		const candidate = new URL(key.url);
		if (
			candidate.pathname === '/api/page' &&
			candidate.searchParams.get('path') === path &&
			candidate.searchParams.get('index') === index
		) {
			const response = await cache.match(key, { ignoreVary: true });
			if (response) return response;
		}
	}
	return null;
}

/**
 * Sert une planche depuis l'archive téléchargée quand le serveur ne répond pas :
 * le CBZ brut (`/api/raw`) ou le paquet préparé pour un CBR (`/api/bundle`).
 * L'archive est lue par tranches : seuls l'index et la planche demandée sont
 * matérialisés.
 */
async function archivedPage(offline: Cache, url: URL): Promise<Response | null> {
	const path = url.searchParams.get('path');
	const rawIndex = url.searchParams.get('index');
	if (path === null || rawIndex === null) return null;
	const index = Number(rawIndex);
	if (!Number.isInteger(index) || index < 0) return null;

	let comic: LoadedComic;
	try {
		comic = await loadComic(offline, path);
	} catch {
		return null;
	}
	if (index >= comic.pages.length) return new Response(null, { status: 404 });

	const page = comic.pages[index];
	const key = `${path}\u0000${index}`;
	let bytes = pageBytes.get(key);
	if (!bytes) {
		try {
			bytes = await readComicPage(comic.blob, page);
		} catch {
			return null;
		}
		rememberPage(key, bytes);
	}
	const type = imageType(page);
	return new Response(new Blob([bytes], { type }), {
		status: 200,
		headers: {
			'content-type': type,
			'content-length': String(bytes.byteLength),
			'cache-control': 'no-store'
		}
	});
}

function rememberPage(key: string, bytes: ArchiveBytes): void {
	remember(pageBytes, MAX_PAGE_BYTES, key, bytes);
}

function remember(
	cache: Map<string, ArchiveBytes>,
	max: number,
	key: string,
	bytes: ArchiveBytes
): void {
	if (cache.size >= max) {
		const oldest = cache.keys().next().value;
		if (oldest !== undefined) cache.delete(oldest);
	}
	cache.set(key, bytes);
}

async function loadComic(offline: Cache, path: string): Promise<LoadedComic> {
	const existing = loadedComics.get(path);
	if (existing) return existing;
	const loading = (async () => {
		const raw = await cachedArchive(offline, path);
		if (!raw) throw new Error('archive absente du cache');
		const blob = await raw.blob();
		const pages = await comicPages(blob);
		if (pages.length === 0) throw new Error('archive sans planche');
		return { blob, pages };
	})();
	loadedComics.set(path, loading);
	loading.catch(() => {
		if (loadedComics.get(path) === loading) loadedComics.delete(path);
	});
	if (loadedComics.size > MAX_LOADED_COMICS) {
		for (const key of loadedComics.keys()) {
			if (key !== path) {
				loadedComics.delete(key);
				break;
			}
		}
	}
	return loading;
}

async function cachedRaw(offline: Cache, path: string): Promise<Response | null> {
	return cachedApi(offline, path, ['/api/raw']);
}

/** Archive de bande dessinée : CBZ brut ou paquet CBR préparé par le serveur. */
async function cachedArchive(offline: Cache, path: string): Promise<Response | null> {
	return cachedApi(offline, path, ['/api/raw', '/api/bundle']);
}

async function cachedApi(
	offline: Cache,
	path: string,
	endpoints: readonly string[]
): Promise<Response | null> {
	const keys = await offline.keys();
	for (const key of keys) {
		const candidate = new URL(key.url);
		if (endpoints.includes(candidate.pathname) && candidate.searchParams.get('path') === path) {
			return offline.match(key, { ignoreVary: true });
		}
	}
	return null;
}

// ── EPUB téléchargé ────────────────────────────────────────────────────────

/** Détail du livre rangé au téléchargement (il contient les `href` des chapitres). */
type CachedDetail = { chapters?: { index: number; href: string }[] };

async function cachedBookDetail(offline: Cache, path: string): Promise<CachedDetail | null> {
	const keys = await offline.keys();
	for (const key of keys) {
		const candidate = new URL(key.url);
		if (candidate.pathname !== '/api/book' || candidate.searchParams.get('path') !== path) continue;
		const response = await offline.match(key, { ignoreVary: true });
		if (!response) continue;
		try {
			return (await response.json()) as CachedDetail;
		} catch {
			return null;
		}
	}
	return null;
}

async function loadedEpub(offline: Cache, path: string): Promise<LoadedEpub> {
	const existing = loadedEpubs.get(path);
	if (existing) return existing;
	const loading = (async () => {
		const raw = await cachedRaw(offline, path);
		if (!raw) throw new Error('archive absente du cache');
		const blob = await raw.blob();
		const entries = await archiveEntries(blob);
		if (entries.length === 0) throw new Error('archive vide');
		return { blob, entries };
	})();
	loadedEpubs.set(path, loading);
	loading.catch(() => {
		if (loadedEpubs.get(path) === loading) loadedEpubs.delete(path);
	});
	if (loadedEpubs.size > MAX_LOADED_EPUBS) {
		for (const key of loadedEpubs.keys()) {
			if (key !== path) {
				loadedEpubs.delete(key);
				break;
			}
		}
	}
	return loading;
}

async function readEpubEntry(
	offline: Cache,
	path: string,
	name: string
): Promise<ArchiveBytes | null> {
	const epub = await loadedEpub(offline, path);
	const entry = findEntry(epub.entries, name);
	if (!entry) return null;
	const key = `${path}\u0000${entry.name}`;
	let bytes = epubBytes.get(key);
	if (!bytes) {
		bytes = await readArchiveEntry(epub.blob, entry);
		remember(epubBytes, MAX_EPUB_BYTES, key, bytes);
	}
	return bytes;
}

async function archivedEpub(offline: Cache, url: URL): Promise<Response | null> {
	const path = url.searchParams.get('path');
	if (path === null) return null;
	if (!(await cachedRaw(offline, path))) return null;
	if (url.pathname === '/api/chapter') return archivedChapter(offline, path, url);
	if (url.pathname === '/api/asset') return archivedAsset(offline, path, url);
	return null;
}

async function archivedChapter(
	offline: Cache,
	path: string,
	url: URL
): Promise<Response> {
	const rawIndex = url.searchParams.get('index');
	if (rawIndex === null) return new Response(null, { status: 400 });
	const index = Number(rawIndex);
	if (!Number.isInteger(index) || index < 0) return new Response(null, { status: 400 });

	const detail = await cachedBookDetail(offline, path);
	const chapters = detail?.chapters ?? [];
	const chapter = chapters.find((item) => item.index === index) ?? chapters[index];
	if (!chapter) return new Response(null, { status: 404 });

	let bytes: ArchiveBytes | null;
	try {
		bytes = await readEpubEntry(offline, path, chapter.href);
	} catch {
		return new Response(null, { status: 404 });
	}
	if (!bytes) return new Response(null, { status: 404 });

	const html = new TextDecoder().decode(bytes);
	const rewritten = rewriteHtml(html, dirOf(chapter.href), path, sw.location.origin);
	return new Response(rewritten, {
		status: 200,
		headers: {
			'content-type': 'text/html; charset=utf-8',
			'cache-control': 'no-cache'
		}
	});
}

function cleanInner(raw: string): string | null {
	const parts: string[] = [];
	for (const segment of raw.split('/')) {
		if (segment === '' || segment === '.') continue;
		if (segment === '..') return null;
		parts.push(segment);
	}
	return parts.length > 0 ? parts.join('/') : null;
}

async function archivedAsset(
	offline: Cache,
	path: string,
	url: URL
): Promise<Response> {
	const rawInner = url.searchParams.get('inner');
	if (rawInner === null) return new Response(null, { status: 400 });
	const inner = cleanInner(rawInner);
	if (inner === null) return new Response(null, { status: 400 });

	let bytes: ArchiveBytes | null;
	try {
		bytes = await readEpubEntry(offline, path, inner);
	} catch {
		return new Response(null, { status: 404 });
	}
	if (!bytes) return new Response(null, { status: 404 });

	const type = contentType(inner);
	const isCss = inner.toLowerCase().endsWith('.css');
	const body = isCss
		? rewriteCss(new TextDecoder().decode(bytes), dirOf(inner), path, sw.location.origin)
		: new Blob([bytes], { type });

	return new Response(body, {
		status: 200,
		headers: {
			'content-type': type,
			'cache-control': 'no-store'
		}
	});
}

/** Oublie les plus anciennes entrées d'un cache (ordre d'insertion). */
async function trim(cache: Cache, max: number): Promise<void> {
	const keys = await cache.keys();
	const excess = keys.length - max;
	if (excess <= 0) return;
	await Promise.all(keys.slice(0, excess).map((key) => cache.delete(key)));
}
