// Détail d'un livre (sommaire, nombre de pages, position), chargé **une seule
// fois** et préchargé au survol d'une carte.
//
// Le lecteur le redemande à chaque ouverture : sans mémoire, chaque clic
// attendait le serveur (lecture de l'archive, du PDF…). Le préchargement au
// survol rend l'ouverture presque immédiate, et la première page se prépare
// pendant que la main va de la carte au lien.
//
// La promesse est mémorisée telle quelle : deux appels rapprochés (survol puis
// clic) partagent la même requête. Un échec n'est pas gardé.

import { bookUrl, chapterUrl, pageUrl, pageWidth, type BookDetail } from './api';

export type DetailResult =
	| { ok: true; detail: BookDetail }
	| { ok: false; status: number; body: string };

const loads = new Map<string, Promise<DetailResult>>();

/** Détail du livre, ou le corps de l'erreur (diagnostic traduisible). */
export function loadDetail(rel: string): Promise<DetailResult> {
	const known = loads.get(rel);
	if (known) return known;

	const pending = fetch(bookUrl(rel)).then(async (response): Promise<DetailResult> => {
		if (!response.ok) return { ok: false, status: response.status, body: await response.text() };
		return { ok: true, detail: (await response.json()) as BookDetail };
	});

	// Un réseau absent ne doit pas condamner le livre pour la session.
	pending.catch(() => loads.delete(rel));
	loads.set(rel, pending);
	return pending;
}

/** Précharge le détail, puis de quoi afficher la première page. */
export function prefetchBook(rel: string): void {
	void loadDetail(rel).then((result) => {
		if (result.ok) warmFirstPage(rel, result.detail);
	});
}

function warmFirstPage(rel: string, detail: BookDetail): void {
	if (typeof window === 'undefined') return;
	// EPUB : le premier chapitre est un petit document HTML (ses images suivent).
	if (detail.format === 'epub') {
		void fetch(chapterUrl(rel, 0)).catch(() => {});
		return;
	}
	// PDF : le fichier entier est lourd, on le laisse à l'ouverture.
	if (detail.format === 'pdf' || !detail.pages) return;
	const width = pageWidth(window.innerWidth, window.devicePixelRatio);
	const image = new Image();
	image.decoding = 'async';
	image.src = pageUrl(rel, 0, detail.modified, width);
}
