// Réécriture des URL d'un document EPUB, côté navigateur.
//
// Même travail que `backend/src/rewrite.rs` : un chapitre écrit pour être lu
// dans son archive désigne ses images, styles et polices en relatif. Une fois
// injecté dans la page du lecteur, ces chemins doivent pointer vers
// `/api/asset?path=<livre>&inner=<ressource>`, servi par le service worker
// depuis l'EPUB téléchargé. Les feuilles de style subissent la même
// transformation (`url(...)` et `@import`).

const encoder = new TextEncoder();

/** Encode une valeur pour un paramètre de requête (RFC 3986, comme le backend). */
export function encodeParam(value: string): string {
	let out = '';
	for (const byte of encoder.encode(value)) {
		const unreserved =
			(byte >= 0x41 && byte <= 0x5a) ||
			(byte >= 0x61 && byte <= 0x7a) ||
			(byte >= 0x30 && byte <= 0x39) ||
			byte === 0x2d ||
			byte === 0x5f ||
			byte === 0x2e ||
			byte === 0x7e;
		out += unreserved ? String.fromCharCode(byte) : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
	}
	return out;
}

/** URL d'une ressource d'un livre, servie par l'API. */
export function assetUrl(assetBase: string, bookRel: string, inner: string): string {
	return `${assetBase.replace(/\/+$/, '')}/api/asset?path=${encodeParam(bookRel)}&inner=${encodeParam(inner)}`;
}

/** Dossier contenant un chemin d'archive (`''` s'il n'y en a pas). */
export function dirOf(path: string): string {
	const slash = path.lastIndexOf('/');
	return slash < 0 ? '' : path.slice(0, slash);
}

/** Résout `href` depuis le dossier `dir`, en repliant `.` et `..`. */
export function joinPath(dir: string, href: string): string {
	const parts: string[] = [];
	for (const segment of [...dir.split('/'), ...href.split('/')]) {
		if (segment === '' || segment === '.') continue;
		if (segment === '..') {
			parts.pop();
			continue;
		}
		parts.push(segment);
	}
	return parts.join('/');
}

/** `true` pour une URL absolue, un protocole relatif ou un fragment. */
function isAbsolute(value: string): boolean {
	const trimmed = value.trim();
	if (trimmed.startsWith('#') || trimmed.startsWith('//')) return true;
	return /^[a-zA-Z0-9+.-]+:/.test(trimmed);
}

/** Chemin dans l'archive désigné par `value`, ou `null` s'il n'y a rien à résoudre. */
function innerFor(dir: string, value: string): string | null {
	const trimmed = value.trim();
	if (trimmed === '' || isAbsolute(trimmed)) return null;
	const hash = trimmed.indexOf('#');
	const path = hash < 0 ? trimmed : trimmed.slice(0, hash);
	if (path === '') return null;
	return joinPath(dir, decodePercent(path));
}

function decodePercent(value: string): string {
	if (!value.includes('%')) return value;
	const bytes: number[] = [];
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
		bytes.push(...encoder.encode(char));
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

const STYLE_RE = /<style([^>]*)>([\s\S]*?)<\/style>/gi;
const ATTR_RE = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)')/gi;
const URL_RE = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]+))\s*\)/gi;
const IMPORT_RE = /@import\s+(["'])([^"']+)["']/gi;

/** Réécrit les URL d'un document XHTML/HTML. */
export function rewriteHtml(
	html: string,
	docDir: string,
	bookRel: string,
	assetBase: string
): string {
	const withStyles = html.replace(STYLE_RE, (_, attrs: string, body: string) =>
		`<style${attrs}>${rewriteCss(body, docDir, bookRel, assetBase)}</style>`
	);

	let out = '';
	let rest = withStyles;
	while (rest.length > 0) {
		const position = rest.indexOf('<');
		if (position < 0) {
			out += rest;
			break;
		}
		out += rest.slice(0, position);
		rest = rest.slice(position);

		if (rest.startsWith('<!--')) {
			const end = rest.indexOf('-->', 4);
			if (end < 0) {
				out += rest;
				break;
			}
			out += rest.slice(0, end + 3);
			rest = rest.slice(end + 3);
			continue;
		}

		const end = tagEnd(rest);
		if (end < 0) {
			out += rest;
			break;
		}
		out += rewriteTag(rest.slice(0, end + 1), docDir, bookRel, assetBase);
		rest = rest.slice(end + 1);
	}
	return out;
}

/** Index du `>` qui ferme la balise, hors guillemets (`-1` s'il manque). */
function tagEnd(s: string): number {
	let quote: string | null = null;
	for (let index = 0; index < s.length; index++) {
		const char = s[index];
		if (quote === null && (char === '"' || char === "'")) quote = char;
		else if (quote !== null && char === quote) quote = null;
		else if (quote === null && char === '>') return index;
	}
	return -1;
}

/** Réécrit une balise complète (`<img src="…">`). */
function rewriteTag(
	tag: string,
	docDir: string,
	bookRel: string,
	assetBase: string
): string {
	if (tag.startsWith('</') || tag.startsWith('<!') || tag.startsWith('<?')) return tag;

	const nameMatch = /^<([a-zA-Z0-9:_-]*)/.exec(tag);
	const name = (nameMatch?.[1] ?? '').toLowerCase();
	const isAnchor = name === 'a';

	return tag.replace(ATTR_RE, (match, attr: string, _quoted, double, single) => {
		const lower = attr.toLowerCase();
		const value: string = double ?? single ?? '';

		// Un gestionnaire d'événements n'a rien à faire dans un livre tiers.
		if (lower.startsWith('on') && lower.length > 2 && /^[a-z]+$/.test(lower.slice(2))) {
			return '';
		}
		if (!['src', 'href', 'xlink:href', 'poster'].includes(lower)) return match;

		if (isAnchor) {
			if (isAbsolute(value)) return match;
			return '';
		}

		const inner = innerFor(docDir, value);
		return inner === null
			? match
			: `${attr}="${assetUrl(assetBase, bookRel, inner)}"`;
	});
}

/** Réécrit une feuille de style (`url(...)` et `@import`). */
export function rewriteCss(
	text: string,
	sheetDir: string,
	bookRel: string,
	assetBase: string
): string {
	const withUrls = text.replace(URL_RE, (match, double, single, bare) => {
		const value: string = double ?? single ?? bare ?? '';
		const inner = innerFor(sheetDir, value);
		return inner === null ? match : `url("${assetUrl(assetBase, bookRel, inner)}")`;
	});
	return withUrls.replace(IMPORT_RE, (match, _quote, target: string) => {
		const inner = innerFor(sheetDir, target);
		return inner === null ? match : `@import "${assetUrl(assetBase, bookRel, inner)}"`;
	});
}
