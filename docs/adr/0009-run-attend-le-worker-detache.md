# ADR-0009 — `agenticos run` attend son worker détaché par défaut

Statut : Acceptée · 13 octobre 2026 · Précisée par ADR-0010 (orphelins au redémarrage, pid écrit par le seul worker)

Précise ADR-0002 et ADR-0005 sans les remplacer.

## Contexte

ADR-0002 fait tourner chaque run dans un process détaché, pour qu'un redémarrage du serveur ne le tue pas. ADR-0005 veut que le CLI sorte en code 0 seulement sur `OK`, parce que le Planificateur de tâches Windows ne voit un échec qu'à travers le code de sortie. Un CLI qui rend la main dès le lancement sortirait toujours en 0 : les routines en échec redeviendraient invisibles dans le Planificateur, ce qui est la douleur de départ du PRD.

## Décision

- `agenticos run <action>` crée `runs/<id>/`, lance un worker détaché (`node src/cli.ts __worker <id>`), puis attend la fin du run en relisant `meta.json`. Tuer le CLI qui attend ne tue pas le worker.
- `agenticos run <action> --detach` rend la main dès le worker lancé et affiche l'id du run. C'est l'usage du serveur.
- Codes de sortie de `agenticos run` :
  - `0` : `OK` ;
  - `1` : état technique (`ECHEC`, `TIMEOUT`, `ARRETE`) ;
  - `2` : erreur d'usage, action inconnue ou invalide ; aucun run n'est créé ;
  - `3` : verdict autre que `OK` (`PARTIEL`, `PANNE`, `A_VALIDER`, `INCONNU`).
- Le worker exécute un instantané de l'action pris au lancement et stocké dans `meta.json`, sans relire le registre : ce qui tourne est ce qui a été validé.
- Runner `script` : une ligne `STATUT:` dans les 5 premières lignes non vides de la sortie standard l'emporte. Sinon, code 0 donne `OK` et tout autre code donne `ECHEC` avec la cause « code de sortie N ».
- Les arguments d'un script ne sont jamais concaténés dans une ligne de commande : ils passent au script par l'environnement du process.
- `runs/` se trouve à la racine d'AgenticOS, déduite de l'emplacement du code et non du dossier courant. `AGENTICOS_RUNS_DIR` la remplace, pour les tests.

## Conséquences

- Les tâches planifiées gardent un code de sortie fiable, comme avec `Invoke-Routine.ps1`.
- Le serveur distingue un échec technique (1) d'un verdict non OK (3) sans relire le CR.
- Un run dont le worker disparaît sans statut final est marqué `ECHEC` par le premier lecteur qui le constate (CLI qui attend, `agenticos show`, serveur en M1) ; un run sans pid de worker plus de 60 s après sa création aussi.
- `meta.json` suffit à reconstruire ce qui a tourné, avec quels paramètres, lancé d'où.
