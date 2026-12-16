import { describe, expect, it } from 'vitest';
import {
	archiveEntries,
	comicPages,
	contentType,
	findEntry,
	imageType,
	readArchiveEntry,
	readComicPage
} from './archive';

type Bytes = Uint8Array<ArrayBuffer>;
type Entry = { name: string; data: Bytes; deflated?: boolean };

function u16(value: number): Bytes {
	const bytes = new Uint8Array(2);
	new DataView(bytes.buffer).setUint16(0, value, true);
	return bytes;
}

function u32(value: number): Bytes {
	const bytes = new Uint8Array(4);
	new DataView(bytes.buffer).setUint32(0, value, true);
	return bytes;
}

function join(parts: Bytes[]): Bytes {
	const total = parts.reduce((sum, part) => sum + part.length, 0);
	const out = new Uint8Array(total);
	let offset = 0;
	for (const part of parts) {
		out.set(part, offset);
		offset += part.length;
	}
	return out;
}

async function deflateRaw(bytes: Bytes): Promise<Bytes> {
	const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function makeZip(entries: Entry[]): Promise<Blob> {
	const encoder = new TextEncoder();
	const local: Bytes[] = [];
	const central: Bytes[] = [];
	let offset = 0;

	for (const entry of entries) {
		const name = encoder.encode(entry.name);
		const stored = entry.deflated ? await deflateRaw(entry.data) : entry.data;
		const method = entry.deflated ? 8 : 0;
		const localHeader = join([
			u32(0x04034b50),
			u16(20),
			u16(0x0800),
			u16(method),
			u16(0),
			u16(0),
			u32(0),
			u32(stored.length),
			u32(entry.data.length),
			u16(name.length),
			u16(0),
			name
		]);
		local.push(localHeader, stored);

		central.push(
			join([
				u32(0x02014b50),
				u16(20),
				u16(20),
				u16(0x0800),
				u16(method),
				u16(0),
				u16(0),
				u32(0),
				u32(stored.length),
				u32(entry.data.length),
				u16(name.length),
				u16(0),
				u16(0),
				u16(0),
				u16(0),
				u32(0),
				u32(offset),
				name
			])
		);
		offset += localHeader.length + stored.length;
	}

	const directory = join(central);
	const eocd = join([
		u32(0x06054b50),
		u16(0),
		u16(0),
		u16(entries.length),
		u16(entries.length),
		u32(directory.length),
		u32(offset),
		u16(0)
	]);
	return new Blob([...local, directory, eocd]);
}

const encoder = new TextEncoder();

describe('lecture d’une archive CBZ', () => {
	it('trie naturellement et ignore les dossiers, fichiers cachés et non-images', async () => {
		const blob = await makeZip([
			{ name: '__MACOSX/._1.jpg', data: new Uint8Array([1]) },
			{ name: 'T01/.hidden.jpg', data: new Uint8Array([2]) },
			{ name: 'T01/notes.txt', data: encoding('pas une image') },
			{ name: 'T01/', data: new Uint8Array() },
			{ name: 'T01/10.jpg', data: new Uint8Array([10]) },
			{ name: 'T01/2.jpeg', data: new Uint8Array([2]) },
			{ name: 'T01/1.png', data: new Uint8Array([1]) }
		]);
		const pages = await comicPages(blob);
		expect(pages.map((page) => page.name)).toEqual(['T01/1.png', 'T01/2.jpeg', 'T01/10.jpg']);
	});

	it('extrait une planche stockée sans compression', async () => {
		const content = encoding('image stockée');
		const blob = await makeZip([{ name: 'T01/1.jpg', data: content }]);
		const [page] = await comicPages(blob);
		expect(await readComicPage(blob, page)).toEqual(content);
	});

	it('extrait une planche compressée en deflate', async () => {
		const content = encoding('image compressée '.repeat(50));
		const blob = await makeZip([{ name: 'T01/1.jpg', data: content, deflated: true }]);
		const [page] = await comicPages(blob);
		expect(page.method).toBe(8);
		expect(await readComicPage(blob, page)).toEqual(content);
	});

	it('refuse un fichier qui n’est pas un ZIP', async () => {
		const blob = new Blob([encoding('Rar!\u001a\u0007\u0000')]);
		await expect(comicPages(blob)).rejects.toThrow();
	});

	it('donne le type MIME d’une planche', async () => {
		const blob = await makeZip([
			{ name: 'T01/1.JPG', data: new Uint8Array([1]) },
			{ name: 'T01/2.webp', data: new Uint8Array([2]) }
		]);
		const pages = await comicPages(blob);
		expect(pages.map(imageType)).toEqual(['image/jpeg', 'image/webp']);
	});
});

describe('entrées d’un EPUB', () => {
	it('indexe tous les fichiers et retrouve une entrée par nom', async () => {
		const blob = await makeZip([
			{ name: 'mimetype', data: encoding('application/epub+zip') },
			{ name: 'OEBPS/Text/chap1.xhtml', data: encoding('<p>bonjour</p>'), deflated: true },
			{ name: 'OEBPS/Images/p1.jpg', data: new Uint8Array([1, 2, 3]) }
		]);
		const entries = await archiveEntries(blob);
		expect(entries.map((entry) => entry.name)).toEqual([
			'mimetype',
			'OEBPS/Text/chap1.xhtml',
			'OEBPS/Images/p1.jpg'
		]);

		const chapter = findEntry(entries, 'OEBPS/Text/chap1.xhtml');
		expect(chapter).toBeDefined();
		expect(new TextDecoder().decode(await readArchiveEntry(blob, chapter!))).toBe(
			'<p>bonjour</p>'
		);
	});

	it('tolère la casse et le pourcent-encodage, comme le backend', async () => {
		const blob = await makeZip([
			{ name: 'Mon livre/Images/P1.JPG', data: new Uint8Array([9]) }
		]);
		const entries = await archiveEntries(blob);
		expect(findEntry(entries, 'Mon%20livre%2FImages%2Fp1.jpg')?.name).toBe(
			'Mon livre/Images/P1.JPG'
		);
		expect(findEntry(entries, 'absent.png')).toBeUndefined();
	});

	it('donne les types MIME des ressources', () => {
		expect(contentType('OEBPS/Text/chap1.xhtml')).toBe('text/html; charset=utf-8');
		expect(contentType('OEBPS/Styles/style.css')).toBe('text/css; charset=utf-8');
		expect(contentType('OEBPS/Fonts/font.woff2')).toBe('font/woff2');
		expect(contentType('inconnu.bin')).toBe('application/octet-stream');
	});
});

function encoding(text: string): Bytes {
	return encoder.encode(text);
}
