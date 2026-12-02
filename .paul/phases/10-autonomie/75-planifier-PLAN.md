# #75 — Planifier une action depuis l'IHM : plan court

**But :** depuis la fiche d'une action, Arnaud crée, modifie, active, désactive ou supprime sa tâche `\AgenticOS\<action>` sur l'un des modèles de fréquence, et reprend une tâche héritée `\AgentPO\` d'un clic ; une date laissée vide veut dire « prochaine séance non passée » chez le fournisseur.

**Spec :** ADR-0051 (D271, D279 à D284, grilling du 2 décembre 2026) ; ADR-0004 ; ADR-0018 ; ADR-0015 ; ADR-0026.

**Branches :** AgenticOS `feat/75-planifier` (worktree `C:\dev\agenticos-75`, tiré d'`origin/main`) ; AgentPO `feat/75-date-vide` (worktree `C:\dev\agentpo-75`, tiré d'`origin/master`, PR sur `master`).

**Maquettes validées :** `docs/design/planifier-75/maquette.html` (fiche d'action : formulaire par modèle, prochain passage, tâche en lecture seule « à reprendre » et « hors modèles »).

## Lots (tests d'abord)

1. **Modèles, pur** — `src/schedule/models.ts` : validation des quatre modèles (heure à la minute, N semaines 1 à 4, N heures 1 à 23, plage début avant fin, jours), traduction modèle vers déclencheur natif (JSON pour le script), reconnaissance déclencheur lu vers modèle ou `hors-modeles` avec libellé lisible. Tests aux bords et aller-retour.
2. **Ligne de commande et périmètre, pur** — `src/schedule/command.ts` : construction de la commande (`conhost --headless "<node>" "<racine>\src\cli.ts" run <action> [--p v]`), règle des paramètres (tous facultatifs ; valeur choisie seulement pour un `string` à `pattern`, motif du manifeste et jeu fermé), analyse d'une commande lue, verdict `modifiable` ou raison (`heritee`, `hors-modeles`, `commande`, `non-planifiable`).
   **Tests de garde :**
   - seules les tâches `<scheduleFolder><action>` d'une action du registre sont modifiables (`serveur`, `prune`, nom inconnu : jamais) ;
   - rien de non fiable dans la ligne de commande : valeur avec espace, guillemet, tiret en tête, `&`, `%`, saut de ligne, ou hors motif du manifeste refusée ; l'identifiant vient du registre ; un paramètre `text`, `path`, `questions` ou sans motif ne prend jamais de valeur ;
   - une tâche `\AgentPO\` ou hors modèles reste en lecture seule (set, enable, disable, delete refusés, code 2) ; `reprendre` ne fait que la désactiver.
3. **Lecture enrichie** — `src/server/schedule.ts` : le script constant de lecture rend aussi le déclencheur et l'action de chaque tâche ; `ScheduledTask` les porte ; vue de la fiche (`modifiable`, raison, modèle reconnu, prochain passage). Tests de `parseTasks` sur des sorties réelles capturées.
4. **CLI `agenticos schedule`** — `src/schedule/cli.ts`, `src/cli.ts` : `set` (`--modele`, champs du modèle, `--param k=v`), `enable`, `disable`, `delete`, `reprendre` ; relecture avant écriture, verrou `schedule`, écriture par PowerShell à script fixe et JSON sur l'entrée standard (fonction injectable ; les tests n'appellent jamais le vrai Planificateur) ; reprise sûre (création, relecture, puis désactivation ; jamais deux tâches actives). Codes 0, 1, 2.
5. **Serveur** — `POST /api/schedule/:actionId` par le launcher et `LaunchGate`, relecture forcée du Planificateur après succès, `rescan`. Configuration `scheduleFolder` (défaut `\AgenticOS\`, doit être dans `taskFolders`), `config.example.yaml`.
6. **Interface** (maquette validée) — bloc « Planification » de la fiche d'action : modèle, champs, paramètres facultatifs, prochain passage, activer / désactiver, supprimer à deux clics ; lecture seule avec raison et bouton « Reprendre sous \AgenticOS\ » pour une tâche héritée. Textes d'iZy éventuels par ecrire-comme-arnaud.
7. **AgentPO** (`C:\dev\agentpo-75`) — `product-rituels` : « date vide = prochaine séance non passée » (séance du jour comptée si elle n'a pas commencé) ; libellés `depart` des trois actions `rituel-*`. Tests ou vérifications du dépôt AgentPO s'il en a.
8. **Docs** — guide utilisateur (fiche d'action, modèles, reprise, CLI), PRD (R23, R24 complétées, R nouvelles), `docs/bascule-routines.md` (le bouton Reprendre), `config.example.yaml`.

## Fin

Revue opus du diff et de sécurité (écriture du Planificateur, ligne de commande), corrections, `npm run ci` lancé seul, veille bloquée, puis push et PR (et PR AgentPO sur `master`). Preuve réelle (Arnaud) : une tâche créée depuis la fiche tourne à l'heure dite ; son run est lu.
