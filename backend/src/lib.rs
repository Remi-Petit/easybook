//! Bibliothèque `easybook` : catalogue d'un dossier de livres et lecture.
//!
//! - [`api`] : serveur HTTP (axum) + WebSocket temps réel.
//! - [`accounts`] : comptes, identités OIDC et sessions (SQLite).
//! - [`auth`] : connexion, garde des routes, administration des comptes.
//! - [`oidc`] : client OpenID Connect (code + PKCE).
//! - [`passkeys`] : connexion par passkey (WebAuthn).
//! - [`library`] : scan récursif du dossier `books/`.
//! - [`formats`] : formats reconnus — **un module par format**.
//! - [`archive`] : ouverture des archives ZIP (helpers partagés EPUB/CBZ).
//! - [`rewrite`] : réécriture des URL d'un document (HTML, CSS).
//! - [`write`] : création d'une catégorie, dépôt d'un livre (validation, renommage).
//! - [`thumbnail`] : couvertures (extraction, vignette, cache).
//! - [`resize`] : planches réduites à la largeur de l'écran.
//! - [`pages`] : nombre de pages d'un livre (comptage, cache).
//! - [`problem`] : diagnostic traduisible (un code + ses paramètres).
//! - [`perf_history`] : historique des mesures RAM/CPU (SQLite, 30 jours max).
//! - [`storage`] : espace disque (bibliothèque, couvertures, bases, code).
//! - [`watcher`] : interprétation des événements du système de fichiers.
//! - [`config`] : configuration (`config.yml`).

pub mod accounts;
pub mod alloc;
pub mod api;
pub mod archive;
pub mod auth;
pub mod bundle;
pub mod config;
pub mod formats;
pub mod library;
pub mod oidc;
pub mod pages;
pub mod passkeys;
pub mod perf;
pub mod perf_history;
pub mod problem;
pub mod progress;
pub mod readings;
pub mod resize;
pub mod rewrite;
pub mod storage;
pub mod thumbnail;
pub mod watcher;
pub mod write;
