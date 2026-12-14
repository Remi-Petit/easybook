# syntax=docker/dockerfile:1

# Image **unique** d'easybook : l'API Rust, l'interface SvelteKit et nginx
# tournent dans le même conteneur, supervisés par `scripts/docker-entrypoint.sh`
# (voir ce fichier pour le pourquoi du superviseur).
#
#   docker compose up --build                                  # développement (rapide)
#   docker compose -f docker-compose.release.yml up --build   # image de production
#   → interface + API : http://localhost:5200 (dev), :5300 (release)
#
# nginx est le seul point d'entrée : il sert les fichiers compilés du frontend,
# relaie `/api` et `/ws` vers l'API Rust, et le reste vers le serveur SvelteKit.
# Le navigateur ne connaît donc qu'une seule origine — pas de CORS, pas de
# second port à publier.

# Profil de compilation du backend : `release` (défaut : c'est l'image publiée et
# celle de la CI) ou `dev` (compilation incrémentale rapide, binaire non optimisé).
ARG BACKEND_PROFILE=release

# ── 1. Backend (Rust) ────────────────────────────────────────────────────
FROM rust:1.98-slim-bookworm AS backend-base

# `unrar` (format CBR) embarque les sources C++ d'unrar et les compile : il faut
# donc un compilateur C++ en plus de Rust.
RUN apt-get update \
    && apt-get install -y --no-install-recommends g++ make \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /build/backend

# ── 1a. Compilation release : reproductible, optimisée, mise en cache par couches ──

# Manifestes **normalisés** : la version du paquet est remise à 0.0.0 dans une
# étape à part. Chaque release la change ; sans ça, la couche des dépendances
# était invalidée à chaque tag et toutes les dépendances étaient recompilées
# (mesuré : 5,3–6,5 min par release sur v0.8.0 → v0.8.3). La sortie de cette
# étape est identique d'une release à l'autre (seule la mtime diffère, et
# BuildKit ne la compte pas dans le checksum), donc les couches suivantes
# restent en cache.
FROM backend-base AS backend-manifests

WORKDIR /manifests
COPY backend/Cargo.toml backend/Cargo.lock ./
RUN sed -i 's/^version = "[^"]*"/version = "0.0.0"/' Cargo.toml \
    && sed -i '/^name = "easybook"/{n;s/^version = "[^"]*"/version = "0.0.0"/}' Cargo.lock

FROM backend-base AS backend-release

# Les dépendances changent rarement : on les compile seules, à partir d'une
# crate vide. Modifier `src/` ne les recompile alors pas. `Cargo.lock` est
# versionné : la construction résout exactement les versions testées en CI.
COPY --from=backend-manifests /manifests/Cargo.toml /manifests/Cargo.lock ./
RUN mkdir -p src \
    && printf '' > src/lib.rs \
    && printf 'fn main() {}\n' > src/main.rs \
    && cargo build --release --locked

COPY backend/src ./src
# Les vrais manifestes (version publiée) : `cargo` ne recompile alors que le
# crate `easybook`, les dépendances déjà construites restent valides.
COPY backend/Cargo.toml backend/Cargo.lock ./
# `touch` : les vraies sources doivent paraître plus récentes que la crate vide.
RUN touch src/lib.rs src/main.rs && cargo build --release --locked \
    && install -D target/release/easybook /out/easybook

# ── 1b. Compilation dev : incrémentale, pour l'aller-retour en local ──────────────
FROM backend-base AS backend-dev

COPY backend/Cargo.toml backend/Cargo.lock ./
COPY backend/src ./src
# `target/` et le registre vivent dans des caches BuildKit, hors de l'image :
# modifier un fichier de `src/` ne recompile que easybook (les dépendances,
# optimisées par le profil dev de Cargo.toml, ne le sont qu'une fois). Le binaire
# est copié dans la même commande : le cache n'est pas visible à l'étape suivante.
RUN --mount=type=cache,target=/usr/local/cargo/registry,sharing=locked \
    --mount=type=cache,target=/usr/local/cargo/git,sharing=locked \
    --mount=type=cache,target=/build/backend/target \
    cargo build --locked \
    && install -D target/debug/easybook /out/easybook

FROM backend-${BACKEND_PROFILE} AS backend

# ── 2. Frontend (SvelteKit, adapter-node) ──────────────────────────────────

# Lockfile versionné : installation reproductible, et la couche reste valide
# tant que les dépendances ne changent pas. Même principe que côté Rust : la
# version est neutralisée dans une étape amont, pour que `bun install` ne soit
# pas invalidé à chaque release. Le vrai `package.json` revient avec le
# `COPY frontend/` ci-dessous, avant le build (c'est lui que lit `vite.config.ts`).
FROM oven/bun:1.3.8-slim AS frontend-manifests

WORKDIR /manifests
COPY frontend/package.json frontend/bun.lock ./
RUN sed -i 's/"version": "[^"]*"/"version": "0.0.0"/' package.json

FROM oven/bun:1.3.8-slim AS frontend

WORKDIR /build
COPY --from=frontend-manifests /manifests/package.json /manifests/bun.lock ./
RUN bun install --frozen-lockfile

COPY frontend/ ./
# `build/` est autonome : serveur compilé, client compilé, dépendances incluses.
RUN bun run build

# ── 3. Exécution : nginx + Node + API ──────────────────────────────────────
FROM node:22-bookworm-slim AS runtime

# L'image officielle embarque npm, corepack et yarn alors que le runtime ne lance
# que `node /app/build/index.js`. Ces outils n'ont rien à faire dans l'image
# publiée : npm traîne son propre arbre de dépendances (cross-spawn, CVE-2026-137199,
# signalé par Trivy) et élargit inutilement la surface d'attaque.
RUN rm -rf /usr/local/lib/node_modules/npm \
    /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm \
    /usr/local/bin/npx \
    /usr/local/bin/corepack \
    /opt/yarn-v1.22.22 \
    /usr/local/bin/yarn \
    /usr/local/bin/yarnpkg

# nginx (le point d'entrée), `curl` pour le healthcheck. Debian bookworm fournit
# nginx 1.22, largement suffisant ici.
RUN apt-get update \
    && apt-get install -y --no-install-recommends nginx curl \
    && rm -rf /var/lib/apt/lists/* \
    && rm -f /etc/nginx/sites-enabled/default

WORKDIR /app

COPY --from=backend /out/easybook /usr/local/bin/easybook
COPY backend/config.yml /app/config.yml
COPY --from=frontend --chown=node:node /build/build /app/build
COPY docker/nginx.conf /etc/nginx/nginx.conf
COPY docker/security-headers.conf /etc/nginx/security-headers.conf
COPY scripts/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
# Un dossier de travail Windows (`core.autocrlf=true`) livre le script en CRLF :
# le noyau lit alors un shebang `#!/bin/bash\r`, ne trouve pas l'interpréteur et
# le conteneur boucle sur « exec /usr/local/bin/docker-entrypoint.sh: no such
# file or directory ». Le `.gitattributes` du dépôt impose LF ; ce `sed` couvre
# en plus les sources obtenues autrement (archive ZIP, `git archive`).
RUN sed -i 's/\r$//' \
        /usr/local/bin/docker-entrypoint.sh \
        /etc/nginx/nginx.conf \
        /etc/nginx/security-headers.conf \
    && chmod +x /usr/local/bin/docker-entrypoint.sh

# Trois process, donc trois jeux de variables — et **pas** un `PORT` commun :
# le serveur SvelteKit lit `PORT`/`HOST`, l'API Rust aussi. Le superviseur
# exporte les bons noms au lancement de chacun (voir `docker-entrypoint.sh`).
#
# Tout écoute sur la boucle locale du conteneur, sauf nginx : publier un port
# (`-p 5100:8080`) ne relaie pas vers `127.0.0.1`, et seul nginx doit être
# joignable depuis l'extérieur.
#
# `MALLOC_TRIM_THRESHOLD_` : Argon2id (hachage des mots de passe) réclame 19 Mio
# le temps d'un hachage — à la création de l'administrateur, puis à chaque
# connexion. Sans ce réglage, glibc garde cette arène et ne la rend jamais :
# mesuré 31 Mo de RSS au repos au lieu de 12, et 85 Mo au lieu de 36 après
# 500 onglets WebSocket. `MALLOC_ARENA_MAX` a été essayé aussi : aucun gain de
# plus, et un pic CPU plus haut sur les rafales — écarté.
#
# `NODE_OPTIONS` : le serveur SvelteKit est le plus gros consommateur privé du
# conteneur (~20 Mo sur 26). Des espaces jeunes plus petits font tomber son tas
# à ~18 Mo (mesuré), et `max-old-space-size` l'empêche de doubler sous charge.
# Rien n'y est stocké : l'interface ne garde pas de données, elle rend du HTML.
ENV API_PORT=8091 \
    API_HOST=127.0.0.1 \
    UI_PORT=3100 \
    UI_HOST=127.0.0.1 \
    NODE_ENV=production \
    NODE_OPTIONS="--max-semi-space-size=1 --max-old-space-size=128" \
    BOOKS_ROOT=/books \
    EASYBOOK_CONFIG=/app/config.yml \
    EASYBOOK_HOST=127.0.0.1 \
    EASYBOOK_DATA_DIR=/data \
    MALLOC_TRIM_THRESHOLD_=131072

# `PUBLIC_EASYBOOK_API=/` : l'API est sur la **même origine** que l'interface
# (nginx). Lue au démarrage par le serveur SvelteKit (`$env/dynamic/public`),
# la valeur reste surchargeable pour un déploiement en deux parties.
ENV PUBLIC_EASYBOOK_API=/

# L'API écrit dans la bibliothèque (création de catégories, dépôt de livres) :
# le dossier doit exister et appartenir à l'utilisateur du conteneur, sinon un
# volume nommé serait créé avec les droits de root.
#
# `/data` : la base des comptes (SQLite). À monter en volume, sinon les comptes
# disparaissent avec le conteneur.
RUN mkdir -p /books /data && chown node:node /books /data
VOLUME /data

USER node
EXPOSE 8080

# Deux requêtes : l'API (par nginx) et l'interface (par nginx aussi). Un
# conteneur dont une seule moitié répond se diagnostique très mal.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8080/api/health >/dev/null \
        && curl -fsS http://127.0.0.1:8080/ >/dev/null || exit 1

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
