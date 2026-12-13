# Skills Copilot

Skills tiers installés depuis [github/awesome-copilot](https://github.com/github/awesome-copilot)
(commit `661f6a79af554bc8dde726805b757a35b3a6224a`, licence MIT — voir [`LICENSE`](./LICENSE)).

VS Code découvre les skills des dossiers `.github/skills/<nom>/SKILL.md` : aucun réglage à
faire. Un skill se charge automatiquement quand la demande correspond à sa description, ou
se déclenche à la main via `/<nom>` dans le chat.

## Installés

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

## Mise à jour

Recopier le dossier du skill depuis `github/awesome-copilot/skills/<nom>/`, puis mettre à jour
le commit de référence ci-dessus. Les skills s'adaptent au dépôt : certains lisent
`.github/workflows/`, d'autres lancent `git` ou `gh`. Aucun n'est nécessaire au build ni à la
CI — les supprimer ne casse rien.
