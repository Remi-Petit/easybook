import { describe, expect, it } from 'vitest';
import { imagePageOf, isImageOnlyPage, readerDocument } from './epub-page';

describe('pages EPUB en image seule', () => {
	it('reconnaît une couverture avec un titre masqué', () => {
		const html = `<html><head><title>Chainsaw Man</title></head>
			<body><section class="cover"><h1 class="hidden">Couverture</h1>
			<img src="couv.jpg"/></section></body></html>`;
		expect(isImageOnlyPage(html)).toBe(true);
	});

	it('reconnaît une illustration plein page entourée de conteneurs', () => {
		const html = `<html><body epub:type="frontmatter"><section>
			<div><h1 class="hidden">Titre</h1><div class="img">
			<img alt="Titre" src="titre.jpg"/></div></div></section></body></html>`;
		expect(isImageOnlyPage(html)).toBe(true);
	});

	it('ne classe pas un chapitre texte comme image seule', () => {
		const html = `<html><body><section><h1>Titre</h1>
			<p>Un vrai paragraphe de texte.</p><img src="illustration.jpg"/></section></body></html>`;
		expect(isImageOnlyPage(html)).toBe(false);
	});

	it('ne classe pas une page sans image comme image seule', () => {
		const html = '<html><body><p>Bonjour</p></body></html>';
		expect(isImageOnlyPage(html)).toBe(false);
	});

	it('extrait l’image et son texte alternatif', () => {
		const html = `<html><body><section class="cover">
			<img alt="Couverture&nbsp;:" src="http://localhost:5200/api/asset?path=a.epub&amp;inner=OEBPS%2Fcouv.jpg"/>
			</section></body></html>`;
		expect(imagePageOf(html)).toEqual({
			src: 'http://localhost:5200/api/asset?path=a.epub&inner=OEBPS%2Fcouv.jpg',
			alt: 'Couverture :'
		});
		expect(imagePageOf('<html><body><p>Texte</p><img src="x.jpg"/></body></html>')).toBeNull();
	});
});

describe('document EPUB du lecteur', () => {
	it('ajoute la marge basse dans le head quand il existe', () => {
		const out = readerDocument('<html><head><title>T</title></head><body><p>Texte</p></body></html>');
		expect(out).toContain('data-easybook="reader"');
		expect(out).toContain('padding-bottom: 6rem');
		expect(out.indexOf('data-easybook="reader"')).toBeLessThan(out.indexOf('</head>'));
	});

	it('ajoute la marge basse dans le body sinon', () => {
		const out = readerDocument('<html><body><p>Texte</p></body></html>');
		expect(out).toContain('<body><style data-easybook="reader">');
	});
});
