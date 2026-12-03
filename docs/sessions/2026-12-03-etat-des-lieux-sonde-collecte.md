# État des lieux — sonde d'événements Jira (#46) et collecte du contexte d'un sujet (#77), 3 décembre 2026

## Fait

- **#46 et #77 livrées ensemble** :
  - menées en parallèle dans deux worktrees, fusionnées dans l'ordre #46 puis #77 sur une branche commune, une seule PR (#156) ;
  - grilling `.paul/phases/10-autonomie/46-77-grilling.md` (D285 à D308) ;
  - maquette validée `docs/design/sonde-collecte-46-77/maquette.html` ;
  - ADR-0052 (sonde) et ADR-0053 (collecte) ;
  - PRD § 6.19 (R157 à R164) et § 6.20 (R165 à R172), guide utilisateur.
- **Commun** : un analyseur de blocs structurés (`src/runs/blocks.ts`) pour `evenements` et `pieces`, sur la forme du bloc `questions`.
- **#46, sonde d'événements** :
  - clé de manifeste `declenche:` (table `{ evenement, action, params }`, gabarits `{{ref}}` et `{{cible}}`), vérifiée au chargement ;
  - en fin de run de la sonde (`OK` ou `PARTIEL`), le worker lance les départs par `agenticos run --declencheur --evenement`, un à la fois, 20 au plus, arrêt au premier code 5, code 1 ou délai ; ni la source ni la clé ne vont à l'agent ;
  - trace `declenchements` dans le `meta.json` de la sonde, panneau « Déclenchements » sur la page du run ;
  - rôle `fournit: brouillon` : groupe « Brouillons » dans « À décider », marque `brouillon` (Relu, Classer, annulable).
- **#77, collecte du contexte** :
  - rôle `fournit: pieces` et clé `contexte_sujets: actifs` (sujets actifs injectés en données, 16 Ko au plus) ;
  - bloc `pieces` extrait par le worker, borné au sujet du run ou aux sujets actifs, URL http(s) de 500 caractères au plus ;
  - `pieces.json` écrit par le serveur seul ; `POST /api/runs/:id/pieces` joint les cochées et écarte les autres en un geste, par `agenticos sujet attach --url` (le CLI reste le seul écrivain de `sujets/`) ;
  - panneau « Pièces proposées » sur la page du run, encart et bouton « Collecter le contexte » sur la fiche du sujet, groupe « Pièces à trier » dans « À décider ».
- **Côté AgentPO** (branche `feat/m9-sonde-collecte`) : actions `sonde-jira` (Haiku) et `collecte-contexte`, consignes, et la parade « `ref` et `cible` viennent seulement des champs renvoyés par Jira ».
- **Vérifications** :
  - revues opus de code et de sécurité sur chaque branche : un bloquant (#77, pièces perdues après une coupe sur une espace) et les points importants corrigés (`eee0777`, `5d5ca7d`) ; risques assumés écrits dans ADR-0052 (clés brûlées par injection, cibles qui lisent le même texte non fiable) ;
  - CI locale de chaque branche, puis de la branche fusionnée : 4 742 tests, 0 échec, build vert ;
  - quatre écrans contrôlés dans le navigateur sur des données factices (1440 px, 375 px, mode sombre), gestes compris ;
  - CI GitHub de la PR #156 verte (9 min 27 s), fusion `2524d10`.
- **Livraison** : build et redémarrage de `\AgenticOS\serveur` à 16 h 40, sans run en cours ; ouro84/agentpo#154 fusionnée et tirée dans la copie d'AgentPO ; `/api/health` sans erreur, registre sans erreur, `sonde-jira` et `collecte-contexte` chargées.

## Reste

- **Preuves réelles** (D294, D308), gestes d'Arnaud : un tour de sonde sur Jira sans aucune écriture ; une collecte sur un sujet réel. #46 et #77 restent ouvertes jusque-là.
- **Planifications** à poser depuis la fiche : sonde toutes les 2 h de 9 h à 17 h les jours ouvrés, collecte à 7 h 30 les jours ouvrés.
- **Barre haute à 1440 px** : `.topbar__tools` déborde de 29 px en production (défaut antérieur), confié à la session de #47.
- **M9 reste ouvert** : rituels depuis l'agenda Outlook (#47), écran « Aujourd'hui » (#48), spike du trigger claude.ai (#7). Critère de sortie : un ticket entrant ou une réunion à venir produit un brouillon dans « À décider » sans que personne lance rien.
