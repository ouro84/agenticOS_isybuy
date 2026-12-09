# État des lieux — fédération des fournisseurs (#11), 8 décembre 2026

## Fait

- **Cadrage** : grilling D387 à D400 (`.paul/phases/11-partage/11-grilling.md`), plan `11-federation-PLAN.md`, ADR-0062, PRD § 6.26 (R215 à R222), guide « Déclarer un fournisseur » (`docs/guide/14-declarer-une-action/05-declarer-un-fournisseur.md`), invariant ajouté au CLAUDE.md.
- **Code** (branche `feat/11-federation`, une PR pour le lot) :
  - clés `providers` et `providerRoots` de `config.yaml` ;
  - découverte, accord et dédoublonnage (`src/federation/`), registre du poste par `loadPosteRegistry` ;
  - `agenticos fournisseur accepter|refuser --dossier`, seul écrivain de `state/fournisseurs.json` ;
  - route `POST /api/providers` (dossier de l'instantané, jamais du corps) et encart « Fournisseurs à accepter », livré d'après la maquette validée (`docs/design/fournisseurs-11/`, preuves à 1440 et 375 px), avec « Ne plus charger » en tête du groupe d'un découvert accepté (D401) ;
  - santé : `fournisseurs` et `planificateur:action-inconnue:<dossier><tâche>`, pour toute tâche lue (tous les `taskFolders`) dont la commande est `cli.ts run <id>` ;
  - `drift` permis dans le manifeste d'un fournisseur chargé (D400).
- **Registre du code** : `actions.yaml` ne garde que la plomberie et `providers/notion-sujets`. AgentPO, AgentQA, `providers/brief-matinal` et le `drift` en sortent. Le test du manifeste cloud-trigger lit désormais une fixture neutre (`test/fixtures/registry/cloud-trigger/`).
- **AgentPO** : branche `feat/11-drift-fournisseur`, un commit local qui déclare le `drift` dans `AgentPO/.agenticos/actions.yaml`. Rien n'est poussé.

## Décisions

- Un découvert non chargé a pour état sa décision ; `invalide` est réservé à ce qui doit charger.
- Avant l'accord, seul le manifeste est lu (256 Ko, aucun include suivi).
- Un découvert refusé ne participe pas au dédoublonnage ; un découvert en attente ou refusé ne masque jamais un accepté, quel que soit l'ordre des dossiers (D395 précisée).
- Nom de fournisseur dans `fournisseurs.json` : la règle du chargeur (texte trimé, 128 caractères au plus, sans caractère de contrôle), la même pour le lecteur et l'écrivain.
- Fédération limitée au registre de la configuration du poste.

## Procédure de bascule du poste d'Arnaud

À faire par Arnaud, dans cet ordre, hors créneaux de routines. L'étape 3 est indispensable : tant que `providers:` manque dans `config.yaml`, le nouveau code ne charge ni AgentPO, ni AgentQA, ni le brief.

1. Fusionner la PR AgentPO du `drift` (`feat/11-drift-fournisseur`).
2. Vérifier la copie du brief, déjà faite : `%USERPROFILE%\.agenticos\fournisseurs\brief-matinal` contient `actions.yaml` et ses fichiers.
3. Ajouter `providers:` à `%USERPROFILE%\.agenticos\config.yaml`, avec les manifestes d'AgentPO, d'AgentQA et du brief :
   - `<...>\AgentPO\.agenticos\actions.yaml`
   - `<...>\AgentQA\.agenticos\actions.yaml`
   - `%USERPROFILE%\.agenticos\fournisseurs\brief-matinal\actions.yaml`
   Leurs copies découvertes sous `providerRoots` sont alors écartées (D395).
4. Tirer le code en production, builder, puis redémarrer le serveur (tâche `\AgenticOS\serveur`) hors créneaux.
5. Vérifier `/api/actions` :
   - même liste d'ids qu'avant ;
   - `providers` sans `en-attente` ;
   - aucune erreur ;
   - aucun avertissement de parcours (par exemple `qa-testabilite` introuvable) ;
   - la liste `undeclared` identique à celle d'avant la bascule (le `drift` vient maintenant du manifeste d'AgentPO).
   À l'écran, l'ordre des actions change : la plomberie de l'OS vient en tête, puis les fournisseurs de `providers:`. Le regarder une fois.
6. Lancer `brief-etat` : il doit finir `OK`.
7. Contrôler qu'aucune tâche planifiée ne remonte `planificateur:action-inconnue:<dossier><tâche>` dans la santé : toutes les tâches lues comptent (`\AgenticOS\`, `\AgentPO\`…) dès que leur commande lance `cli.ts run <id>` ; une tâche encore sur `Invoke-Routine.ps1` n'est pas regardée.

## Bascule faite le 9 décembre 2026

Faite à 8 h 30, hors créneaux et sans run en cours. La copie du brief ne différait que par ses fins de ligne, repassées en LF. L'ancienne configuration est gardée dans `config.yaml.avant-11`. Avant le pull, le registre fédéré a été chargé à blanc avec le nouveau code et la vraie configuration. Après le redémarrage : mêmes 45 ids, 0 erreur, `undeclared` inchangé, 3 fournisseurs `explicite` / `charge`, santé sans `action-inconnue`, `brief-etat` `OK`.

## Preuve réelle prévue

Un dossier factice `<parent>/essai-fournisseur/.agenticos/actions.yaml` apparaît « à accepter » ; accepté, son action se lance ; refusé, il se tait. Faite le 9 décembre 2026 en production : le dossier est apparu « en attente » ; accepté depuis l'IHM, son action a été chargée et son run (`20261209-085323-essai-fournisseur-387d`) a fini `OK` ; « Ne plus charger » l'a refusé, et un lancement rend `404 action inconnue` ; le dossier factice a ensuite été supprimé. L'entrée `refuse` reste dans `fournisseurs.json`, sans effet.

## Ce qui reste

- Rien pour #11 : CI locale verte (5 793 tests), PR #219 et ouro84/agentpo#236 fusionnées le 9 décembre, bascule et preuve réelle faites, issue fermée.
- M10 reste ouvert : #49 et #50 (prompts d'installation et de mise à jour dans le README).
