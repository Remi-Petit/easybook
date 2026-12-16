// Détection d'une page EPUB qui n'est qu'une image (couverture, illustration
// pleine page). Ces pages occupent tout l'écran comme une planche CBZ ; les
// chapitres texte sont rendus dans un cadre isolé pour que les styles du livre
// ne fuient pas dans l'application.

export type ImagePage = { src: string; alt: string };

/** Marge basse ajoutée au document : le texte ne finit pas collé au pager. */
const READER_STYLE =
	'<style data-easybook="reader">body { padding-bottom: 6rem !important; }</style>';

/** Ajoute la marge basse de lecture au document EPUB. */
export function readerDocument(html: string): string {
	if (/<\/head\s*>/i.test(html)) {
		return html.replace(/<\/head\s*>/i, `${READER_STYLE}</head>`);
	}
	if (/<body\b[^>]*>/i.test(html)) {
		return html.replace(/<body\b[^>]*>/i, (tag) => `${tag}${READER_STYLE}`);
	}
	return `${READER_STYLE}${html}`;
}

/**
 * `true` quand le document contient une seule image et aucun texte visible.
 * Les titres masqués (`class="hidden"`) et l'en-tête HTML sont ignorés.
 */
export function isImageOnlyPage(html: string): boolean {
	const images = html.match(/<img\b/gi)?.length ?? 0;
	if (images !== 1) return false;

	const withoutChrome = html
		.replace(/<head[\s\S]*?<\/head>/gi, ' ')
		.replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
		.replace(
			/<([a-z][a-z0-9:-]*)[^>]*\bclass\s*=\s*(["'])[^"']*\bhidden\b[^"']*\2[^>]*>[\s\S]*?<\/\1>/gi,
			' '
		);

	const text = withoutChrome
		.replace(/<[^>]*>/g, ' ')
		.replace(/&[^;]+;/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();

	return text.length === 0;
}

/** Image unique d'une page en image seule, avec son texte alternatif. */
export function imagePageOf(html: string): ImagePage | null {
	if (!isImageOnlyPage(html)) return null;
	const tag = /<img\b[^>]*>/i.exec(html)?.[0];
	if (!tag) return null;
	const src = attribute(tag, 'src');
	if (!src) return null;
	return { src: decodeEntities(src), alt: decodeEntities(attribute(tag, 'alt')) };
}

function attribute(tag: string, name: string): string {
	const match = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag);
	return match ? (match[2] ?? match[3] ?? '') : '';
}

function decodeEntities(value: string): string {
	return value
		.replace(/&amp;/g, '&')
		.replace(/&quot;/g, '"')
		.replace(/&#39;|&apos;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&nbsp;/g, ' ');
}
