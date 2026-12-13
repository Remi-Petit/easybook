// Adresse de l'API pour le **serveur** (chargement de la session, rendu SSR).
//
// Le navigateur, lui, reste sur l'origine de la page (voir `apiBase()`) : le
// cookie de session ne suivrait pas un appel inter-origines. Ce module ne lit
// donc que ce que le serveur sait : son environnement.

import { env } from '$env/dynamic/private';
import { env as publicEnv } from '$env/dynamic/public';
import { serverBase } from '$lib/api';

/**
 * Adresse absolue de l'API.
 *
 * `PUBLIC_EASYBOOK_API` absolue l'emporte (déploiement qui sert l'interface et
 * l'API séparément). Sinon, l'API locale : `API_PORT`/`API_HOST` dans le
 * conteneur, `PORT` en développement — le même que celui lu par l'API Rust dans
 * le `.env` du dépôt.
 */
export function serverApiBase(): string {
	const configured = publicEnv.PUBLIC_EASYBOOK_API?.trim();
	if (configured && /^https?:\/\//i.test(configured)) return configured.replace(/\/+$/, '');
	return serverBase({ API_HOST: env.API_HOST, API_PORT: env.API_PORT, PORT: env.PORT });
}
