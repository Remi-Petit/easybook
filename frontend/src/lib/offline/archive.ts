// Lecture d'une archive ZIP (CBZ ou EPUB) directement dans le navigateur.
//
// Le téléchargement hors ligne garde le fichier original (`/api/raw`), pas une
// planche par page ni un chapitre à la fois. Pour lire sans serveur, on lit le
// répertoire central du ZIP depuis un `Blob` puis on ne matérialise que
// l'entrée demandée. Un `Blob` garde le fichier dans le stockage sans le charger
// en entier dans le tas JS.
//
// Le tri et le filtrage reprennent ceux du backend (`formats::natural_cmp`,
// `formats::is_image`, `formats::is_noise`) : les index doivent désigner la
// même planche en ligne et hors ligne.

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const ZIP64_LIMIT = 0xffffffff;
const ENCRYPTED_FLAG = 0x0001;

const IMAGE_TYPES: Record<string, string> = {
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	png: 'image/png',
	gif: 'image/gif',
	webp: 'image/webp',
	avif: 'image/avif',
	bmp: 'image/bmp'
};

const CONTENT_TYPES: Record<string, string> = {
	...IMAGE_TYPES,
	xhtml: 'text/html; charset=utf-8',
	html: 'text/html; charset=utf-8',
	htm: 'text/html; charset=utf-8',
	css: 'text/css; charset=utf-8',
	js: 'text/javascript; charset=utf-8',
	json: 'application/json',
	ncx: 'application/xml; charset=utf-8',
	xml: 'application/xml; charset=utf-8',
	opf: 'application/xml; charset=utf-8',
	txt: 'text/plain; charset=utf-8',
	svg: 'image/svg+xml',
	ttf: 'font/ttf',
	otf: 'font/otf',
	woff: 'font/woff',
	woff2: 'font/woff2',
	mp3: 'audio/mpeg',
	m4a: 'audio/mp4',
	mp4: 'video/mp4',
	vtt: 'text/vtt; charset=utf-8'
};

export type ArchiveEntry = {
	name: string;
	method: number;
	compressedSize: number;
	uncompressedSize: number;
	/** Position du début de l'en-tête local dans l'archive. */
	localOffset: number;
};

export type ComicPage = ArchiveEntry;

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');

function isImage(name: string): boolean {
	const dot = name.lastIndexOf('.');
	if (dot < 0) return false;
	return name.slice(dot + 1).toLowerCase() in IMAGE_TYPES;
}

function isNoise(name: string): boolean {
	if (name.startsWith('__MACOSX/')) return true;
	return name
		.split('/')
		.some((segment) => segment.startsWith('.') && segment.length > 0);
}

function normalize(name: string): string {
	return name.replace(/\\/g, '/');
}

/** Comparaison naturelle : `2.jpeg` avant `10.jpeg`. */
function naturalCompare(a: string, b: string): number {
	const left = encoder.encode(a);
	const right = encoder.encode(b);
	let i = 0;
	let j = 0;

	while (i < left.length && j < right.length) {
		const da = left[i] >= 48 && left[i] <= 57;
		const db = right[j] >= 48 && right[j] <= 57;
		if (da && db) {
			let endA = i;
			while (endA < left.length && left[endA] >= 48 && left[endA] <= 57) endA++;
			let endB = j;
			while (endB < right.length && right[endB] >= 48 && right[endB] <= 57) endB++;
			let startA = i;
			while (startA < endA - 1 && left[startA] === 48) startA++;
			let startB = j;
			while (startB < endB - 1 && right[startB] === 48) startB++;
			const lenA = endA - startA;
			const lenB = endB - startB;
			if (lenA !== lenB) return lenA - lenB;
			for (let offset = 0; offset < lenA; offset++) {
				const diff = left[startA + offset] - right[startB + offset];
				if (diff !== 0) return diff;
			}
			i = endA;
			j = endB;
			continue;
		}
		const ca = left[i] >= 65 && left[i] <= 90 ? left[i] + 32 : left[i];
		const cb = right[j] >= 65 && right[j] <= 90 ? right[j] + 32 : right[j];
		if (ca !== cb) return ca - cb;
		i += 1;
		j += 1;
	}

	return left.length - i - (right.length - j);
}

export type ArchiveBytes = Uint8Array<ArrayBuffer>;

async function readBytes(blob: Blob, start: number, end: number): Promise<ArchiveBytes> {
	return new Uint8Array(await blob.slice(start, end).arrayBuffer());
}

/** Décode les séquences `%XX` d'un nom d'entrée (comme `rewrite::decode`). */
export function decodePercent(value: string): string {
	if (!value.includes('%')) return value;
	const bytes: number[] = [];
	const text = new TextEncoder();
	let index = 0;
	while (index < value.length) {
		if (value.charCodeAt(index) === 0x25 && index + 2 < value.length) {
			const high = hex(value.charCodeAt(index + 1));
			const low = hex(value.charCodeAt(index + 2));
			if (high !== null && low !== null) {
				bytes.push(high * 16 + low);
				index += 3;
				continue;
			}
		}
		const code = value.codePointAt(index) ?? 0;
		const char = String.fromCodePoint(code);
		bytes.push(...text.encode(char));
		index += char.length;
	}
	return new TextDecoder().decode(new Uint8Array(bytes));
}

function hex(code: number): number | null {
	if (code >= 0x30 && code <= 0x39) return code - 0x30;
	if (code >= 0x61 && code <= 0x66) return code - 0x61 + 10;
	if (code >= 0x41 && code <= 0x46) return code - 0x41 + 10;
	return null;
}

/**
 * Indexe toutes les entrées d'une archive ZIP.
 *
 * Lève une erreur si le fichier n'est pas un ZIP lisible ou s'il utilise des
 * tailles ZIP64, que le navigateur ne saurait pas dépasser de toute façon en
 * mémoire.
 */
export async function archiveEntries(blob: Blob): Promise<ArchiveEntry[]> {
	const size = blob.size;
	if (size < 22) throw new Error('archive trop petite');

	const tailLength = Math.min(size, 65_557);
	const tailStart = size - tailLength;
	const tail = await readBytes(blob, tailStart, size);
	const tailView = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);

	let eocd = -1;
	for (let i = tail.length - 22; i >= 0; i--) {
		if (tailView.getUint32(i, true) !== EOCD_SIGNATURE) continue;
		const commentLength = tailView.getUint16(i + 20, true);
		if (i + 22 + commentLength === tail.length) {
			eocd = i;
			break;
		}
		if (eocd < 0) eocd = i;
	}
	if (eocd < 0) throw new Error('archive ZIP invalide : fin introuvable');

	const total = tailView.getUint16(eocd + 10, true);
	const directorySize = tailView.getUint32(eocd + 12, true);
	const directoryOffset = tailView.getUint32(eocd + 16, true);
	if (total === 0xffff || directorySize === ZIP64_LIMIT || directoryOffset === ZIP64_LIMIT) {
		throw new Error('archive ZIP64 non prise en charge');
	}

	const eocdAbsolute = tailStart + eocd;
	const base = Math.max(0, eocdAbsolute - directorySize - directoryOffset);
	const directoryStart = base + directoryOffset;
	const directory = await readBytes(blob, directoryStart, directoryStart + directorySize);
	const view = new DataView(directory.buffer, directory.byteOffset, directory.byteLength);

	const entries: ArchiveEntry[] = [];
	let position = 0;
	for (let index = 0; index < total; index++) {
		if (position + 46 > directory.length) throw new Error('répertoire ZIP tronqué');
		if (view.getUint32(position, true) !== CENTRAL_SIGNATURE) {
			throw new Error('répertoire ZIP invalide');
		}
		const method = view.getUint16(position + 10, true);
		const compressedSize = view.getUint32(position + 20, true);
		const uncompressedSize = view.getUint32(position + 24, true);
		const nameLength = view.getUint16(position + 28, true);
		const extraLength = view.getUint16(position + 30, true);
		const commentLength = view.getUint16(position + 32, true);
		const localOffset = view.getUint32(position + 42, true);
		const nameStart = position + 46;
		const name = normalize(decoder.decode(directory.subarray(nameStart, nameStart + nameLength)));

		if (
			compressedSize === ZIP64_LIMIT ||
			uncompressedSize === ZIP64_LIMIT ||
			localOffset === ZIP64_LIMIT
		) {
			throw new Error('archive ZIP64 non prise en charge');
		}
		if (!name.endsWith('/')) {
			entries.push({
				name,
				method,
				compressedSize,
				uncompressedSize,
				localOffset: base + localOffset
			});
		}
		position += 46 + nameLength + extraLength + commentLength;
	}

	return entries;
}

/**
 * Indexe les planches d'une archive ZIP, dans l'ordre où le serveur les sert.
 */
export async function comicPages(blob: Blob): Promise<ComicPage[]> {
	const entries = await archiveEntries(blob);
	const pages = entries.filter((entry) => !isNoise(entry.name) && isImage(entry.name));
	pages.sort((a, b) => naturalCompare(a.name, b.name));
	return pages;
}

/**
 * Retrouve une entrée par son nom exact, décodé ou insensible à la casse
 * (même tolérance que `archive::read_named` côté backend).
 */
export function findEntry(entries: ArchiveEntry[], name: string): ArchiveEntry | undefined {
	const exact = entries.find((entry) => entry.name === name);
	if (exact) return exact;
	const decoded = decodePercent(name);
	if (decoded !== name) {
		const byDecoded = entries.find((entry) => entry.name === decoded);
		if (byDecoded) return byDecoded;
	}
	const wanted = decoded.toLowerCase();
	return entries.find((entry) => entry.name.toLowerCase() === wanted);
}

/** Extrait les octets d'une entrée de l'archive. */
export async function readArchiveEntry(blob: Blob, entry: ArchiveEntry): Promise<ArchiveBytes> {
	const headerBytes = await blob.slice(entry.localOffset, entry.localOffset + 30).arrayBuffer();
	const header = new DataView(headerBytes);
	if (header.byteLength < 30 || header.getUint32(0, true) !== LOCAL_SIGNATURE) {
		throw new Error('en-tête ZIP local invalide');
	}
	if ((header.getUint16(6, true) & ENCRYPTED_FLAG) !== 0) {
		throw new Error('archive ZIP chiffrée');
	}
	const nameLength = header.getUint16(26, true);
	const extraLength = header.getUint16(28, true);
	const start = entry.localOffset + 30 + nameLength + extraLength;
	const compressed = await readBytes(blob, start, start + entry.compressedSize);

	if (entry.method === 0) return compressed;
	if (entry.method === 8) {
		if (typeof DecompressionStream === 'undefined') {
			throw new Error('décompression ZIP indisponible');
		}
		const stream = new Blob([compressed]).stream().pipeThrough(
			new DecompressionStream('deflate-raw')
		);
		return new Uint8Array(await new Response(stream).arrayBuffer());
	}
	throw new Error(`méthode ZIP non prise en charge : ${entry.method}`);
}

/** Alias historique pour les planches CBZ. */
export const readComicPage = readArchiveEntry;

/** Type MIME d'une ressource d'archive (mêmes extensions que le backend). */
export function contentType(name: string): string {
	const dot = name.lastIndexOf('.');
	return CONTENT_TYPES[name.slice(dot + 1).toLowerCase()] ?? 'application/octet-stream';
}

/** Type MIME d'une planche (mêmes extensions que le backend). */
export function imageType(page: ComicPage): string {
	const dot = page.name.lastIndexOf('.');
	return IMAGE_TYPES[page.name.slice(dot + 1).toLowerCase()] ?? 'application/octet-stream';
}
