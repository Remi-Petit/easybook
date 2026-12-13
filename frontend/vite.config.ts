import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, loadEnv } from 'vite';
import pkg from './package.json';

// `package.json` fait foi pour la version (voir `scripts/bump-version.mjs`).
const { version } = pkg;

// Le `.env` du dépôt (un cran au-dessus de `frontend/`, où tourne Vite) est la
// source unique du port de l'API en développement — celui que lit aussi le
// backend (dotenvy). Le relais et le rendu serveur visent la même adresse.
const ROOT = '..';

export default defineConfig(({ mode }) => {
	const env = loadEnv(mode, ROOT, '');
	const api = `${env.API_HOST || '127.0.0.1'}:${env.API_PORT || env.PORT || '8091'}`;

	return {
		plugins: [sveltekit()],
		define: { __APP_VERSION__: JSON.stringify(version) },
		// `$env/dynamic/*` lit ce même fichier côté serveur SvelteKit.
		envDir: ROOT,
		// L'image Docker ne copie que la sortie de `build` (pas de `node_modules`) :
		// tout ce que le serveur SvelteKit utilise à l'exécution doit être **dans**
		// le bundle. Les avatars (DiceBear) sont dessinés côté serveur aussi, sinon
		// la barre latérale arriverait sans visage puis se remplirait.
		ssr: {
			noExternal: ['@dicebear/core', '@dicebear/fun-emoji']
		},
		server: {
			// `localhost` résout `::1` en premier sur certaines machines, où IPv6
			// loopback est bloqué : on écoute explicitement sur IPv4.
			host: '127.0.0.1',
			port: 5100,
			// La session est un cookie : le navigateur parle à l'API **par la même
			// origine** que l'interface. C'est le défaut de `apiBase()` ; ce relais
			// le rend vrai en développement, comme nginx le fait dans l'image.
			proxy: {
				'/api': `http://${api}`,
				'/ws': { target: `ws://${api}`, ws: true }
			}
		}
	};
});
