# ADR-0006 — Validation des propositions par `--resume` et `--allowedTools`

Statut : Acceptée · 8 octobre 2026

## Contexte

Les routines tournent en `claude -p`, donc sans interaction. Les écritures sensibles (Jira, Notion) sont en `ask` dans le `.claude/settings.json` d'AgentPO et sont refusées en mode non interactif. Le principe d'AgentPO est « il propose, Arnaud décide », mais aujourd'hui une proposition finit en `PARTIEL` ou `PANNE` et ne peut être exécutée qu'en rouvrant une session Claude Code.

## Décision

- Un run hérite des permissions du `.claude/settings.json` de son `cwd`, plus les `allowedTools` déclarés pour l'action dans le manifeste.
- Un agent qui veut faire une écriture non autorisée la décrit dans un bloc `propositions` (outil, cible, aperçu ; format défini par le préambule `_statut.md`) et termine en `A_VALIDER`.
- Le dashboard affiche chaque proposition avec une case à cocher. « Autoriser et continuer » lance un nouveau run lié : `claude -p --resume <session_id> --allowedTools <outils cochés>` avec une consigne qui ordonne d'exécuter les seules propositions retenues.
- `bypassPermissions` et `--dangerously-skip-permissions` ne sont jamais utilisés.

## Conséquences

- Un run lié reprend le contexte complet de l'agent : pas de recalcul.
- L'élargissement est limité aux outils, pas aux cibles : l'agent pourrait en théorie faire avec l'outil autorisé autre chose que la proposition. La consigne de reprise le cadre, et le CR du run lié montre les appels réellement faits pour contrôle.
- La validité d'une session `--resume` dans le temps est à vérifier en M3 (sessions anciennes, changement de `cwd`).
- Précision du 17 novembre 2026 (ADR-0014) : une action peut aussi déclarer des dossiers autorisés en plus (`add_dirs`, passés à `--add-dir`). Ils font partie des droits déclarés de l'action au même titre que ses `allowedTools`.
