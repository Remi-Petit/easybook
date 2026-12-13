import { describe, expect, it } from 'vitest';
import type { BookInfo, FolderInfo } from '../api';
import { groupItems, offlineBooks, offlineGroups, offlinePreview } from './view';

function book(rel: string): BookInfo {
	return {
		rel,
		name: rel.split('/').pop() ?? rel,
		folder: rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '',
		format: 'cbz',
		readable: true,
		size: 1,
		modified: null,
		pages: 1,
		title: rel
	};
}

function folder(rel: string): FolderInfo {
	return { rel, name: rel.split('/').pop() ?? rel, count: 1, modified: null };
}

const books = [
	book('Mangas/Chainsaw Man/T01.cbz'),
	book('Mangas/Chainsaw Man/T02.cbz'),
	book('Mangas/Chainsaw Man/T03.cbz'),
	book('Seul.cbz'),
	book('Mangas/Berserk/T01.cbz')
];

const folders = [
	folder('Mangas'),
	folder('Mangas/Chainsaw Man'),
	folder('Mangas/Berserk')
];

describe('offlineBooks', () => {
	it('garde les livres présents sur l’appareil, dans l’ordre du catalogue', () => {
		const items = [{ rel: 'Mangas/Chainsaw Man/T02.cbz' }, { rel: 'Seul.cbz' }];
		expect(offlineBooks(books, items).map((entry) => entry.rel)).toEqual([
			'Mangas/Chainsaw Man/T02.cbz',
			'Seul.cbz'
		]);
	});

	it('garde un téléchargement absent du catalogue sous forme de fiche minimale', () => {
		const [entry] = offlineBooks(books, [{ rel: 'Disparu.cbz', title: 'Disparu', format: 'pdf' }]);
		expect(entry).toMatchObject({
			rel: 'Disparu.cbz',
			title: 'Disparu',
			format: 'pdf',
			folder: '',
			readable: true
		});
	});
});

describe('offlineGroups', () => {
	it('range par dossier parent', () => {
		const items = [
			{ rel: 'Mangas/Chainsaw Man/T01.cbz' },
			{ rel: 'Mangas/Chainsaw Man/T02.cbz' },
			{ rel: 'Seul.cbz' }
		];
		expect(offlineGroups(books, items).map((group) => [group.folder, group.books.length])).toEqual([
			['Mangas/Chainsaw Man', 2],
			['', 1]
		]);
	});
});

describe('offlinePreview', () => {
	it('montre une série quand plusieurs tomes sont là, sinon des livres', () => {
		const items = [
			{ rel: 'Mangas/Chainsaw Man/T01.cbz' },
			{ rel: 'Mangas/Chainsaw Man/T02.cbz' },
			{ rel: 'Mangas/Berserk/T01.cbz' },
			{ rel: 'Seul.cbz' }
		];
		const preview = offlinePreview(books, folders, items);
		expect(preview.series.map((entry) => entry.rel)).toEqual(['Mangas/Chainsaw Man']);
		expect(preview.books.map((entry) => entry.rel)).toEqual([
			'Seul.cbz',
			'Mangas/Berserk/T01.cbz'
		]);
	});

	it('ne montre rien sans téléchargement', () => {
		expect(offlinePreview(books, folders, [])).toEqual({ series: [], books: [] });
	});
});

describe('groupItems', () => {
	it('groupe les entrées par dossier, sans le catalogue', () => {
		const groups = groupItems([{ rel: 'A/B/x.cbz' }, { rel: 'A/B/y.cbz' }, { rel: 'z.cbz' }]);
		expect(groups.map((group) => [group.folder, group.items.length])).toEqual([
			['A/B', 2],
			['', 1]
		]);
	});
});
