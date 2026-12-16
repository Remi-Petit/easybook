// Ce qu'il faut télécharger pour lire un livre hors connexion.
//
// Module **pur** : il ne parle ni au réseau ni au cache, ce qui le rend
// testable. Le magasin (`store.svelte.ts`) se contente d'exécuter le plan.

import {
	bundleUrl,
	coverUrl,
	pageUrl,
	rawUrl,
	readUrl,
	type BookDetail,
	type BookInfo
} from '../api';

/**
 * Largeur des planches téléchargées.
 *
 * Une seule largeur est gardée : le service worker sait servir la planche du
 * même index quand le lecteur en demande une autre (téléphone, tablette,
 * rotation d'écran). 1200 px couvre confortablement un téléphone et reste
 * raisonnable en taille pour une série entière.
 */
export const OFFLINE_PAGE_WIDTH = 1200;

/** URL des données de navigation de SvelteKit pour une page. */
export function dataUrl(path: string): string {
	return `${path.replace(/\/+$/, '')}/__data.json`;
}

/** Planches d'une bande dessinée ou d'un manga. */
export function comicFiles(
	rel: string,
	pages: number,
	modified?: number | null,
	width = OFFLINE_PAGE_WIDTH
): string[] {
	const count = Math.max(0, Math.round(pages));
	return Array.from({ length: count }, (_, index) => pageUrl(rel, index, modified, width));
}

/** Les fichiers d'un livre : soit chaque page, soit le fichier entier, soit le paquet préparé par le serveur. */
export type BookPlan =
	/** Une planche par page, à télécharger d'emblée. */
	| { kind: 'pages'; urls: string[] }
	/** Le fichier entier (PDF, CBZ, EPUB). */
	| { kind: 'raw'; urls: string[] }
	/** Un paquet ZIP préparé par le serveur (CBR). */
	| { kind: 'bundle'; urls: string[] };

/** Plan de téléchargement d'un livre, d'après son détail. */
export function bookPlan(
	book: BookInfo,
	detail: BookDetail,
	width = OFFLINE_PAGE_WIDTH
): BookPlan {
	// Un CBR est un RAR, que le navigateur ne sait pas ouvrir. Le serveur en
	// fait un paquet ZIP de planches réduites (option 2), que le lecteur local
	// sait ensuite extraire comme un CBZ.
	if (detail.format === 'cbr') {
		return { kind: 'bundle', urls: [bundleUrl(book.rel, book.modified, width)] };
	}
	// PDF, CBZ et EPUB sont téléchargés en un seul fichier : le lecteur PDF lit
	// les PDF, et l'interface sait ouvrir les ZIP des CBZ et des EPUB (voir
	// `archive.ts` et `rewrite.ts`).
	if (detail.format === 'pdf' || detail.format === 'cbz' || detail.format === 'epub') {
		return { kind: 'raw', urls: [rawUrl(book.rel)] };
	}
	const pages = detail.pages ?? book.pages ?? 0;
	return { kind: 'pages', urls: comicFiles(book.rel, pages, book.modified, width) };
}

/** Ce qui est commun à tous les formats : couverture et page du lecteur. */
export function shellUrls(book: BookInfo): string[] {
	return [coverUrl(book.rel, book.modified), readUrl(book.rel), dataUrl(readUrl(book.rel))];
}
