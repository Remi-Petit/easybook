// Ce que l'on peut montrer quand on est hors connexion.
//
// Le catalogue (livres, dossiers) reste disponible grâce au cache du service
// worker, mais tout n'est pas lisible : seuls les livres **téléchargés** ont
// leurs planches, chapitres ou fichier sur l'appareil. Ces fonctions réduisent
// le catalogue à cette part — et regroupent par série pour la page hors ligne.
//
// Purs : aucun état, aucun accès au navigateur (testables).

import type { BookInfo, FolderInfo } from '$lib/api';
import { parentOf } from '$lib/catalog';

/** Ce que l'index hors ligne dit d'un livre. */
type Item = {
	rel: string;
	title?: string;
	format?: BookInfo['format'];
	size?: number;
	pages?: number | null;
};

/**
 * Fiche minimale pour un téléchargement que le catalogue ne connaît plus (livre
 * retiré du dossier, catalogue pas encore relu) : la carte reste lisible et
 * ouvrable depuis l'appareil.
 */
function synthetic(item: Item): BookInfo {
	const name = item.rel.split('/').pop() ?? item.rel;
	return {
		rel: item.rel,
		name,
		folder: parentOf(item.rel),
		format: item.format ?? 'epub',
		readable: true,
		size: item.size ?? 0,
		modified: null,
		pages: item.pages ?? null,
		title: item.title ?? name
	};
}

/**
 * Livres présents sur l'appareil : ceux du catalogue (dans son ordre), puis les
 * téléchargements qu'il ne connaît plus.
 */
export function offlineBooks(books: BookInfo[], items: Item[]): BookInfo[] {
	const rels = new Set(items.map((item) => item.rel));
	const catalog = new Set(books.map((book) => book.rel));
	return [
		...books.filter((book) => rels.has(book.rel)),
		...items.filter((item) => !catalog.has(item.rel)).map(synthetic)
	];
}

/** Livres téléchargés rangés par dossier parent, dans l'ordre du catalogue. */
export function offlineGroups(
	books: BookInfo[],
	items: Item[]
): { folder: string; books: BookInfo[] }[] {
	const groups = new Map<string, BookInfo[]>();
	for (const book of offlineBooks(books, items)) {
		const folder = parentOf(book.rel);
		const list = groups.get(folder);
		if (list) list.push(book);
		else groups.set(folder, [book]);
	}
	return [...groups].map(([folder, list]) => ({ folder, books: list }));
}

export type OfflinePreview = {
	/** Séries dont plusieurs tomes sont sur l'appareil. */
	series: FolderInfo[];
	/** Livres à montrer seuls (hors de ces séries). */
	books: BookInfo[];
};

/**
 * L'aperçu de l'accueil hors ligne : les séries qui ont plusieurs tomes
 * téléchargés, puis les autres livres. Un tome isolé n'a pas besoin d'une tuile
 * de série : il se montre très bien tout seul.
 */
export function offlinePreview(
	books: BookInfo[],
	folders: FolderInfo[],
	items: Item[]
): OfflinePreview {
	const groups = offlineGroups(books, items);
	const many = new Set(
		groups.filter((group) => group.books.length > 1).map((group) => group.folder)
	);
	return {
		series: folders.filter((folder) => many.has(folder.rel)),
		books: offlineBooks(books, items).filter((book) => !many.has(parentOf(book.rel)))
	};
}

/** Les livres de l'index, regroupés par dossier parent (page `/offline`). */
export function groupItems<T extends Item>(items: T[]): { folder: string; items: T[] }[] {
	const groups = new Map<string, T[]>();
	for (const item of items) {
		const folder = parentOf(item.rel);
		const list = groups.get(folder);
		if (list) list.push(item);
		else groups.set(folder, [item]);
	}
	return [...groups].map(([folder, list]) => ({ folder, items: list }));
}
