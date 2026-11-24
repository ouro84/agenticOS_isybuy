# État des lieux — M6 « Robustesse », 24 novembre 2026

Première session de la V2. Elle a ouvert le jalon M6 par un grilling, puis livré ses cinq issues dans la journée, en autonomie, par sous-agents. Trace : issue de session #53.

## 1. Le cadre

- Garde-fous de l'observation de M5 : les tâches `\AgentPO\` exécutent `agenticos run` depuis la copie OneDrive (premiers passages du 25 au 30 novembre). Tout le travail s'est fait dans des worktrees hors OneDrive (`C:\dev\agenticos-m6`, `C:\dev\agenticos-m6b`) ; la copie OneDrive n'a bougé que par `git pull` après chaque fusion.
- Aucun identifiant technique renommé (#51 en M10).
- Sous-agents : haiku pour les inventaires, sonnet pour l'implémentation courante et les correctifs de revue, opus pour la conception délicate, les ADR et chaque revue de code et de sécurité avant fusion.
- Règle nouvelle d'Arnaud, prise en cours de session : CI locale verte (`npm run ci`) avant tout push, pour ménager les minutes GitHub Actions. Écrite dans `CLAUDE.md` et en mémoire.

## 2. Décisions du grilling (questions interactives)

| Réf. | Décision |
|---|---|
| D1 | Ordre : #32, #35, #34, #33, #31 |
| D2 | Branche par issue, PR, CI verte, revue indépendante, suite locale verte ; Claude fusionne, sauf PR qui touche le CLI `run`, le worker ou les permissions : accord d'Arnaud |
| D3 | Redémarrage de `\AgenticOS\serveur` permis si aucun run EN_COURS et hors créneaux `\AgentPO\` |
| D4 | CI `windows-latest` seul, sur PR et push dans `main` |
| D5, D11 | Configuration `%USERPROFILE%\.agenticos\config.yaml`, défauts = emplacements d'aujourd'hui |
| D6, D12, D13 | Login par `claude auth status`, connecteurs par une action Haiku quotidienne, serveur injoignable dans le bandeau |
| D7 | Orphelin : bandeau 24 h ou jusqu'à lecture, et toast |
| D8 | Transcripts et `prepare/` gzippés à 7 j, purgés à 90 j |
| D9 | Tâches `\AgenticOS\sante-connecteurs` et `\AgenticOS\prune`, au plus 2 runs Haiku réels (0,20 $) |
| D10 | Horloge injectée en process, synchronisation par fait en multi-process |

Les décisions sont dans chaque issue (tableau) et dans #53.

## 3. Ce qui a été livré

| Issue | PR | Contenu | ADR |
|---|---|---|---|
| #32 | #54 | CI GitHub Actions ; tests déterministes (horloge injectée, `test/helpers/wait.ts`, fixtures pilotées par marqueur) ; `npm run ci` | — |
| #35 | #55 | Configuration par utilisateur, rien en dur ; configuration réelle d'Arnaud créée | 0026 |
| #34 | #56, #59, #60 | Santé : login, connecteurs, orphelins visibles, serveur injoignable ; `Install-RoutineTask.ps1` | 0027 (0017 amendée) |
| #33 | #57 | Rétention : `agenticos prune`, action `prune-runs`, lecture des `.gz` | 0028 (0003 précisée) |
| #31 | #58, #59 | Interface renommée iZy OS, logo « Z » | — |

Chaque PR : CI locale verte, revue de code et de sécurité indépendante (opus) dont les constats ont été corrigés avant fusion, CI GitHub verte. Les fusions de #32 à #33 ont eu l'accord d'Arnaud (D2).

## 4. Preuves en production

- Tâches planifiées installées : `\AgenticOS\sante-connecteurs` (7 h 30) et `\AgenticOS\prune` (3 h).
- Sonde des connecteurs, run réel lancé par sa tâche : OK, 0,018 $, Notion, Jira et Outlook répondent, aucun refus de permission. Second run réel le soir, après le passage de Notion à `notion-get-self` : les trois répondent (0,017 $). Budget de la session : 2 runs, 0,034 $.
- Prune, premier passage réel par sa tâche : 8 transcripts compressés, 2,7 Mo gagnés ; un run compressé se relit (163 étapes).
- `/api/health` de production sans erreur après chaque livraison ; les cinq tâches `\AgentPO\` lues avec leur prochain passage.

## 5. Chiffres

| Mesure | Début de session | Fin de session |
|---|---|---|
| Tests | 1 302 | 1 467 sur `main` avant #31 |
| Suite locale | 280 s | 156 s après #32, 189 à 254 s ensuite (la suite grossit) |
| CI GitHub | aucune | verte à chaque PR, ~4 à 5 min de tests sur le runner |

La suite reste verte sous charge (deux suites en parallèle) : c'était le but de #32.

## 6. Ce qui reste

- Sonde des connecteurs : Notion passe par `notion-get-self` (PR #59), aucun contenu lu. Le second run réel (0,017 $) a mis la ligne de statut après le texte, donc INCONNU et toast ; consigne corrigée (PR #60), à prouver au passage planifié du 25 novembre à 7 h 30. Un INCONNU avec un bloc tout OK ne s'affiche pas comme incohérent dans le bandeau.
- Accueil : deux bandeaux « serveur ne répond pas » quand le serveur tombe ; rangée de tuiles qui déborde à 375 px.
- iZy OS : dernières traces visibles retirées et logo « Z » (PR #59). Restent pour #51 les seuls identifiants techniques : CLI `agenticos`, `\AgenticOS\`, `AGENTICOS_*`, `X-AgenticOS`, dossier `LOCALAPPDATA\AgenticOS`, valeur stockée du fournisseur.
- Actions GitHub épinglées par tag, pas par SHA.
- M10 : commentaires qui nomment Arnaud, `persona.yaml`, dossier de tâche d'`Install-StartupTask.ps1`, `cloudId` dans d'anciennes maquettes de `docs/design/`.
- M5 : observation des tâches `\AgentPO\` du 25 au 30 novembre (geste d'Arnaud).
