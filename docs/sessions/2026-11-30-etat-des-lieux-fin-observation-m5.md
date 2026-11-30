# État des lieux : fin de l'observation de M5, 30 novembre 2026

Le 30 novembre marquait la fin du gel de M5 : `src/runs`, le runner, `continue`, le worker, les permissions et `prompts/_statut.md` pouvaient de nouveau changer. La session a levé les reports « après le 30 novembre » et clos la bascule des routines. Trace : issue de session #123.

## 1. Le cadre

- Deux worktrees hors OneDrive pour AgenticOS (`C:\dev\agenticos-m5-fin`, `C:\dev\agenticos-legacy`) et un pour AgentPO (`C:\dev\agentpo-m5-fin`). Les copies OneDrive sont restées sur leur branche principale, mises à jour par `pull --ff-only` après chaque fusion.
- Le retrait du journal hérité a été délégué à un sous-agent opus, relu par un second sous-agent opus indépendant. Une CI locale complète par PR, lancée seule.
- #81 (modèle par action) a été livrée le même jour par une autre session (#125, ADR-0042). La branche du retrait a été rebasée dessus.

## 2. Décisions d'Arnaud

| Sujet | Décision |
|---|---|
| Veille | Ajouter le Sénat et l'Assemblée nationale aux sources réglementaires et aux `WebFetch(domain:…)` de l'action `veille` |
| Journal hérité | Tout retirer : bloc, adaptateur, clé du registre, ids `legacy:`, marques héritées, champs d'API (ADR-0043) |
| Fusions | #124 (AgenticOS) et #126 après son accord explicite, toutes deux touchant le chemin des runs |

## 3. Ce qui a été livré

| PR | Issue | Contenu |
|---|---|---|
| ouro84/agentpo#124 | ouro84/agentpo#123 | `Update-Graph.ps1` écrit `STATUT: PARTIEL` (A-COMPLETER, code 3) ou `STATUT: PANNE` ; Sénat et AN dans la veille |
| #124 | #123 | `ref` documenté dans `prompts/_statut.md`, empreintes `test/fixtures/m5/` régénérées ; `agenticos marks` et `/api/marks` exportent `qualite` (D49, D223) |
| #126 | #6 | Retrait du journal hérité (ADR-0043) : 80 fichiers, environ 2 400 lignes en moins ; `state/server.json` et `firstStartedAt` retirés ; le serveur crée `state/` au démarrage |

Livraison : build et redémarrage de `\AgenticOS\serveur` à 17 h 40, sans run en cours. Contrôles : `/api/health` sans erreur, `qualite` présente sur chaque ligne de `/api/marks` (48 runs marqués sur 154 depuis le 27 novembre), plus de champ `legacy` dans `/api/runs`.

## 4. La bascule de M5

| Routine | Passage par le Planificateur | Résultat |
|---|---|---|
| `audit-hygiene` | 24/11 | OK |
| `collecte-reporting` | 25/11 | OK |
| `rafraichissement-graphe` | 26/11 | ECHEC sur le code 3, corrigé côté AgentPO (#124) ; à revoir le 3/12, attendu `PARTIEL` quand des documents restent à extraire |
| `veille` | 27/11 | PARTIEL, senat.fr refusé ; source ajoutée (#124) ; à revoir le 4/12 |
| `fin-de-sprint` | 30/11 | OK, `20261130-124502-fin-de-sprint-9817` (84 s, 0,26 $) |

`Invoke-Routine.ps1` est retiré d'AgentPO depuis le 27 novembre (ouro84/agentpo#94). La case de bascule de #6 est cochée. Reste le critère de sortie de M5 : deux semaines d'usage depuis le 24 novembre, soit vers le 8 décembre.

## 5. Ce qui reste

- **#76**, pièces jointes d'un sujet et vue 360°, dernière issue de M7 : à mener dans une session dédiée (prompt d'amorce rédigé le 30 novembre).
- **Passages du 3/12 et du 4/12** : vérifier `rafraichissement-graphe` et `veille` après les correctifs d'AgentPO.
- **Fin de M5** vers le 8 décembre : fermer #6, puis passer la phase 6 de PAUL à 100 %.
- **Risque S3 d'ADR-0037** (item piégé lu comme modèle) : réduire les outils de la suite autorisée de `notion-sujets`, à trancher par Arnaud maintenant que `continue` peut changer.
- **#43, #44, #9** (M8) : avec l'accord d'Arnaud.
- **Gestes d'Arnaud** : run réel de #41 (D202), seconde moitié de la preuve de #38, réauthentification du connecteur Microsoft 365 (`sante-connecteurs` PARTIEL le matin), connecteur Atlassian à passer sur l'endpoint v2 avant le 1er mars 2027.
- **Moniteur de PR** : le mode auto a refusé `set_monitor`, et le dépôt refuse la fusion automatique ; ajouter la règle `mcp__ccd_pr__set_monitor` pour que la session soit réveillée sur un échec de CI.
- **Ménage** : les entrées `.git/worktrees/` des worktrees retirés ne se suppriment pas (« Permission denied »), dans les deux dépôts.
