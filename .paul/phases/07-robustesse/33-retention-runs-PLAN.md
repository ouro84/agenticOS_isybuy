# #33 — Rétention des runs : plan

**But :** borner la taille de `runs/` (synchronisé par OneDrive) sans jamais casser l'historique.

**Spec :** issue [ouro84/agenticOS_isybuy#33](https://github.com/ouro84/agenticOS_isybuy/issues/33), décisions D8 et D9 du grilling du 24 novembre 2026. Mesure : 53 Mo pour 66 runs, dont 42 Mo de transcripts et 8 Mo de `prepare/`.

**Branche :** `feat/33-retention-runs`, worktree `C:\dev\agenticos-m6`.

## Tâches

| # | Modèle | Contenu |
|---|---|---|
| 1 | opus | ADR-0028, plan de purge pur, `agenticos prune [--dry-run]`, lecture transparente des `.gz`, effet sur `continue`, exécution planifiée, tests, guide, mesure à blanc sur la production |
| 2 | moi | CI locale, revue (opus), PR, livraison, tâche `\AgenticOS\prune` (3 h), premier passage à blanc puis réel |

## Contraintes

- Jamais un run EN_COURS ; jamais d'état intermédiaire illisible (OneDrive peut verrouiller).
- `report.md`, `meta.json`, `marks.json` à vie ; l'index se reconstruit depuis les fichiers.
- Seuils par défaut 7 j et 90 j, configurables (ADR-0026).
