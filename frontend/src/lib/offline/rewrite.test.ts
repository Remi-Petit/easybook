import { describe, expect, it } from 'vitest';
import {
	assetUrl,
	dirOf,
	encodeParam,
	joinPath,
	rewriteCss,
	rewriteHtml
} from './rewrite';

const BASE = 'http://127.0.0.1:8091';

describe('chemins et encodage', () => {
	it('résout les chemins relatifs', () => {
		expect(joinPath('OEBPS/Text', '../Images/p1.jpg')).toBe('OEBPS/Images/p1.jpg');
		expect(joinPath('OEBPS/Text', 'chap2.xhtml')).toBe('OEBPS/Text/chap2.xhtml');
		expect(joinPath('', 'cover.jpg')).toBe('cover.jpg');
		expect(dirOf('OEBPS/Text/chap1.xhtml')).toBe('OEBPS/Text');
		expect(dirOf('cover.jpg')).toBe('');
	});

	it('encode les paramètres de requête comme le backend', () => {
		expect(encodeParam('Chainsaw Man/T01.epub')).toBe('Chainsaw%20Man%2FT01.epub');
		expect(encodeParam('Images/p1.jpg')).toBe('Images%2Fp1.jpg');
		expect(assetUrl(BASE, 'Livre.epub', 'OEBPS/Images/p1.jpg')).toBe(
			`${BASE}/api/asset?path=Livre.epub&inner=OEBPS%2FImages%2Fp1.jpg`
		);
	});
});

describe('réécriture HTML d’un chapitre', () => {
	it('réécrit images et feuilles de style, neutralise les liens internes', () => {
		const source = `<html><head><link rel="stylesheet" href="style.css"/></head>
			<body><img src="../Images/p1.jpg"/><a href="chap2.xhtml">suite</a></body></html>`;
		const out = rewriteHtml(source, 'OEBPS/Text', 'Livre.epub', BASE);

		expect(out).toContain(
			`href="${BASE}/api/asset?path=Livre.epub&inner=OEBPS%2FText%2Fstyle.css"`
		);
		expect(out).toContain(
			`src="${BASE}/api/asset?path=Livre.epub&inner=OEBPS%2FImages%2Fp1.jpg"`
		);
		expect(out).toContain('>suite</a>');
		expect(out).not.toContain('chap2.xhtml');
	});

	it('garde les liens externes et fragments, retire les gestionnaires', () => {
		const source = `<a href="https://example.org">web</a><a href="#note">note</a>
			<img src="p.jpg" onerror="alert(1)"/>`;
		const out = rewriteHtml(source, 'Text', 'b.epub', BASE);

		expect(out).toContain('href="https://example.org"');
		expect(out).toContain('href="#note"');
		expect(out).not.toContain('onerror');
	});

	it('réécrit les url() des blocs style', () => {
		const source = `<style>body { background: url('../Images/bg.png'); }</style><p>x</p>`;
		const out = rewriteHtml(source, 'OEBPS/Text', 'b.epub', BASE);

		expect(out).toContain(
			`url("${BASE}/api/asset?path=b.epub&inner=OEBPS%2FImages%2Fbg.png")`
		);
	});
});

describe('réécriture CSS', () => {
	it('réécrit url() et @import sans toucher aux data:', () => {
		const sheet = `@import "base.css";
			body { background: url('../Images/bg.png'); }
			.glyph { src: url(data:font/woff2;base64,AAAA) format("woff2"); }`;
		const out = rewriteCss(sheet, 'OEBPS/Styles', 'Livre.epub', BASE);

		expect(out).toContain(
			`@import "${BASE}/api/asset?path=Livre.epub&inner=OEBPS%2FStyles%2Fbase.css"`
		);
		expect(out).toContain(
			`url("${BASE}/api/asset?path=Livre.epub&inner=OEBPS%2FImages%2Fbg.png")`
		);
		expect(out).toContain('data:font/woff2;base64,AAAA');
	});
});
