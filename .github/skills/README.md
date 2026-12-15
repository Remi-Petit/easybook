# Skills Copilot

Un skill se charge automatiquement quand la demande correspond à sa description, ou se
déclenche à la main via `/<nom>` dans le chat.

## Organisation par catégorie

```
.github/skills/
├── awesome-copilot/   skills tiers venus de github/awesome-copilot (licence MIT, voir LICENSE)
└── local/             skills propres à easybook
```

VS Code ne découvre par défaut que les dossiers de premier niveau
(`.github/skills/<skill>/SKILL.md`) : pour que les sous-dossiers soient lus, `.vscode/settings.json`
déclare chaque catégorie dans `chat.agentSkillsLocations` :

```json
"chat.agentSkillsLocations": {
    ".github/skills": true,
    ".github/skills/awesome-copilot": true,
    ".github/skills/local": true
}
```

Ajouter une catégorie (par exemple `.github/skills/rust/`) demande donc deux choses : le
dossier avec ses `<skill>/SKILL.md`, et une entrée dans cette liste.

## `awesome-copilot/`

Skills tiers installés depuis [github/awesome-copilot](https://github.com/github/awesome-copilot)
(commit `661f6a79af554bc8dde726805b757a35b3a6224a`, licence MIT — voir
[`awesome-copilot/LICENSE`](./awesome-copilot/LICENSE)).

| Skill | À quoi il sert ici |
|---|---|
| `github-actions-efficiency` | Auditer `ci.yml` / `release.yml` et réduire minutes de CI et temps de run : cache, `concurrency`, filtres `paths`, matrice, parallélisation. C'est le skill « plus opti, plus efficace ». |
| `github-actions-hardening` | Revoir la sécurité des workflows : injection via `${{ }}`, `pull_request_target`, actions épinglées par SHA, permissions du `GITHUB_TOKEN`, secrets. |
| `diagnose-ci-gate` | Diagnostiquer un check requis en échec : lire la première erreur du log, classer bug / flaky / environnement / pipeline, décider quoi faire. |
| `security-review` | Revue de sécurité raisonnée du code (Rust et TypeScript inclus) : injection, auth et contrôle d'accès, secrets, crypto, dépendances. |
| `multi-stage-dockerfile` | Bonnes pratiques de Dockerfile multi-étapes : image plus petite, couches mieux réutilisées, runtime sans outils de build. |
| `dependabot` | Configurer `dependabot.yml` (groupes cargo et bun, mises à jour de sécurité, tri des PR). |
| `conventional-commit` | Messages de commit au format Conventional Commits, la convention déjà utilisée dans l'historique. |
| `test-gap-audit` | Audit en lecture seule des tests manquants ou trop faibles, avec priorités. |

## `local/`

Skills écrits pour easybook.

| Skill | À quoi il sert ici |
|---|---|
| `pwa-mobile-testing` | Tester le PWA sur Android (émulateur `easybook-pwa` ou téléphone) avec les MCP Argent et agent-device : lecture d'écran, clics, installation, service worker, mode hors ligne, pièges connus (Chrome < 114, `UiAutomation`, tunnel `adb reverse`). |

## Mise à jour

Pour les skills tiers, recopier le dossier du skill depuis
`github/awesome-copilot/skills/<nom>/` vers `.github/skills/awesome-copilot/<nom>/`, puis
mettre à jour le commit de référence ci-dessus. Les skills s'adaptent au dépôt : certains
lisent `.github/workflows/`, d'autres lancent `git` ou `gh`. Aucun n'est nécessaire au build
ni à la CI — les supprimer ne casse rien.
