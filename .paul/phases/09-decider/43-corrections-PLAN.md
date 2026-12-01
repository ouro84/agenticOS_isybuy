# #43 — Corrections réinjectées : plan court

**But :** l'agent suivant d'une action lit les décisions d'Arnaud sur les runs précédents de cette action (retouches, rejets, tel quel), dans un fichier que l'OS lui pointe, sans qu'aucun texte de correction n'entre dans sa consigne ni dans ses arguments.

**Spec :** ADR-0046 (D226 à D237, grilling du 1er décembre 2026) ; ADR-0039 (marque `qualite`) ; ADR-0044 et ADR-0045 (modèle de `contexte_sujet`).

**Branches :** AgenticOS `feat/43-corrections` (worktree `C:\dev\agenticos-43`, tiré d'`origin/main`) ; AgentPO `feat/43-corrections` (worktree `C:\dev\agentpo-43`, tiré d'`origin/master`). Une PR par dépôt ; AgenticOS fusionné et livré d'abord.

## Lots (tests d'abord)

1. **Sélection et forme, pur** — `src/quality/corrections.ts` : `buildCorrections({ actionId, rule, runs, now, operator })` depuis des entrées `{ meta, marks, answers, authorizationOf }` ; quotas séparés, fenêtre, ordre, avant/après par geste, bornes et nettoyage. `test/corrections.test.ts` : chaque geste, marque forgée ignorée, autre action exclue, hors fenêtre exclu, quotas, coupures, contrôles retirés.
2. **Clé de manifeste** — `src/registry/{schema,load}.ts` : `corrections: true | { nombre, tel_quel, jours }`, bornes, refus des autres formes, action claude seulement ; `snapshotAction` la garde, `buildContinuation` la retire. Tests dans les suites du registre et de `continue`.
3. **Écriture par `agenticos run`** — `src/runs/launch.ts` : après l'admission, avant le worker, si l'instantané déclare la clé et que le run n'a pas de parent ; lecture de `runs/` ; aucune entrée = rien ; échec = ligne d'erreur, run lancé. Tests : fichier écrit, absent sans entrée, absent pour une suite, rejeu recalculé.
4. **Ligne et `--add-dir`** — `src/runs/worker.ts`, `src/runners/claude.ts` : relecture revalidée, ligne fixe en fin de consigne ou du prompt système (après le bloc des pièces), dossier ajouté. **Test de garde** : texte piégé dans une marque, absent des arguments, de l'entrée standard et du prompt système du faux claude. Empreintes `test/fixtures/m5/` vertes.
5. **Manifeste de l'OS** — `providers/notion-sujets` : clé et ligne d'usage dans la consigne.
6. **Docs** — guide utilisateur (format du manifeste, où trouver le fichier), PRD (format du manifeste, exigence), `CLAUDE.md` si un invariant bouge, `.paul/STATE.md`, ligne M7 de `docs/roadmap.md` (« reste #134 » corrigé).
7. **AgentPO** — `connaissance/corrections-izy-os.md`, renvoi dans `CLAUDE.md`, clé sur les douze actions mesurées, registre de la connaissance si la règle du dépôt l'exige.

## Fin

Revue indépendante du diff (opus), corrections dans le même lot, un seul `npm run ci` lancé seul, veille bloquée, puis push et PR. Preuve réelle : deux runs de rituel-sprint-planning lancés par Arnaud, CR lu.
