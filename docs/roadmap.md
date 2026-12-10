# Roadmap — AgenticOS

Version 1.0 · 8 octobre 2026. Les exigences R1 à R31 renvoient au PRD.

Principe de découpage : chaque jalon se termine sur quelque chose qu'Arnaud utilise vraiment. Le socle d'exécution passe avant l'interface, et l'interface passe avant le soin visuel, mais le soin visuel fait partie de la V1.

## V1

État au 7 décembre 2026 : la V1 est achevée.

| Jalon | État | Reste |
|---|---|---|
| M0, M1 | faits | — |
| M2 — Lancer | fait, recette validée le 23 novembre | — |
| M3 — Décider | fait, recette validée le 23 novembre | — |
| M4 — Donner envie | fait, relu et fusionné | — |
| M5 — Basculer | fait, milestone fermé le 7 décembre (#6) | — |

Le détail du jour est dans `docs/sessions/`.

### M0 — Socle d'exécution

Le CLI lance une action AgentPO et produit un CR au bon format, sans interface.

- Lecture du registre `actions.yaml` avec `include:` (R1, R4).
- `agenticos run` en process détaché, runner `claude` et runner `script` (R5, R6, R9).
- Préambule `_statut.md`, dossier `runs/<id>/` avec `report.md`, `meta.json`, `transcript.jsonl` (R12, R13, R14).
- Manifeste `AgentPO/.agenticos/actions.yaml` créé avec les 4 routines.

Critère de sortie : `agenticos run audit-hygiene` produit un CR avec statut, durée, coût et `session_id`, identique à ce que produit aujourd'hui `Invoke-Routine.ps1` sur le fond.

### M1 — Voir

Le serveur et une première interface pour relire et suivre.

- Serveur Hono sur `127.0.0.1`, index en mémoire reconstruit depuis `runs/` (R11).
- Boîte CR, historique, recherche et filtres (R26, R31).
- Lecture seule de `_execution.log` d'AgentPO et de l'état du brief (R17). Journal retiré le 30 novembre 2026 (ADR-0043).
- Run en direct par SSE (R28).
- Démarrage du serveur à l'ouverture de session.

Critère de sortie : tous les runs AgentPO depuis le 30 septembre 2026 et le dernier brief sont consultables dans le dashboard.

### M2 — Lancer

- Formulaires de paramètres générés depuis le manifeste ; les 7 actions V1 déclarées (section 6.2 du PRD).
- Palette `Ctrl+K` (R27).
- Stop, file d'attente et limite de 3 runs, anti-doublon (R7, R8, R10).
- Rejouer et Continuer (R20, R21, R22).
- Rechargement à chaud et détection de dérive du registre (R2, R3).

Critère de sortie : une journée de travail sans fenêtre PowerShell pour lancer un agent.

### M3 — Décider

- Bloc `propositions` dans `_statut.md`, statut `A_VALIDER` (R18).
- « Autoriser et continuer » avec `--resume` et `--allowedTools` élargi aux outils cochés (R19).
- Ajout dans le CLAUDE.md d'AgentPO de la règle de déclaration des actions et du format des propositions.

Critère de sortie : une écriture Jira proposée par une routine est validée et exécutée depuis le dashboard.

### M4 — Donner envie

- Direction visuelle fixée avec impeccable, appliquée à tous les écrans.
- Fin de run marquée (R29).
- iZy : états visuels, bulle, `persona.yaml` (R30).

Critère de sortie : Arnaud trouve l'outil beau et ouvre le dashboard sans raison fonctionnelle.

### M5 — Basculer

- Routines AgentPO basculées une par une vers `agenticos run` (R23) ; `Invoke-Routine.ps1` retiré côté AgentPO.
- Prochain passage et dernier résultat des tâches planifiées (R24).
- Toasts Windows cliquables (R25).

Critère de sortie : deux semaines d'usage qui valident les critères de succès du PRD (section 3).

Tenu le 7 décembre 2026. Les cinq routines passent par `agenticos run` depuis le 24 novembre. La dernière preuve du Planificateur date du 30 novembre. Les passages des 3 et 4 décembre, faits après ouro84/agentpo#124, sont bons : `veille` OK, `rafraichissement-graphe` PARTIEL comme prévu, puis OK. `Invoke-Routine.ps1` et `legacy_journal` sont retirés (ADR-0043).

## V2 — Industrialiser

Planifiée le 24 novembre 2026, après validation du POC. But : iZy OS fait l'essentiel du métier de PO, l'humain valide ou réfléchit. Chaque jalon est un milestone GitHub (M6 à M10) ; les issues sont dans le projet « AgenticOS — Roadmap ». Ordre : la robustesse d'abord, l'autonomie après la mesure, le partage en dernier. Le jalon V2 démarre quand M5 est fini.

### M6 — Robustesse

- Renommage de l'interface en iZy OS. Identifiants techniques renommés en `izy-os` par #51 (M10).
- CI GitHub Actions et tests dont les délais ne dépendent plus de la charge de la machine.
- Rétention des `runs/`, santé étendue (login, connecteurs) et reprise sur panne.
- Garde-fou : configuration par utilisateur, aucun chemin ni identité en dur.

Critère de sortie : la suite de tests passe en CI sur chaque pull request, et un run orphelin ou un login perdu se voit dans le bandeau.

État : livré le 24 novembre 2026 (#31 à #35, ADR-0026 à 0028). Critère tenu : CI verte sur chaque pull request de M6 ; run orphelin et login qui expire vus dans le bandeau (navigateur intégré). Bilan : `docs/sessions/2026-11-24-etat-des-lieux.md`.

### M7 — Sujets

- Notion de sujet (PRD, ADR) : un item de la roadmap Notion, ou un sujet créé localement et poussé dans Notion par proposition validée. Les parcours sont déclarés dans le manifeste du fournisseur.
- To-do Notion lue par un run Haiku, mise en cache, rafraîchie au démarrage et par bouton.
- Timeline d'un sujet et vue par sujet : étapes, documents produits, prochaines étapes, jalons. #39 livrée (ADR-0032) : frise de la page du sujet, cinq états d'étape calculés par le serveur, marques d'étape (`izy-os sujet marquer`), repère et étape suivante, lancement direct confirmé, « Ensuite » de l'accueil. #40 livrée (ADR-0033) : panneau Documents de la page du sujet (fichiers produits par étape, aperçu Markdown, texte et JSON, ouverture et affichage dans l'explorateur), recherche et filtres de la liste, « à reprendre ».
- Pièces jointes d'un sujet (liens et fichiers déposés dans `sujets/<id>/pj/`) pour une vue 360°, transmises comme contexte aux runs des actions qui le demandent (#76). #76 livrée (ADR-0044) : dépôt de fichiers et ajout de liens depuis la fiche, écrivain `izy-os sujet attach`, clé `contexte_sujet` dans les manifestes. #133 livrée (ADR-0045) : pièces cochées au lancement, `contexte_sujet` permis avec `skill`, clé déclarée par 19 actions d'AgentPO, d'AgentQA et de specs-reader.
- Confort d'usage : squelettes de chargement sur tous les écrans (#78), refonte des écrans Actions et Historique après une critique impeccable (#79) : #79 livrée (ADR-0034) : Actions par étape de parcours (blocs « À regarder », « Planifiées » en cartes, filtres, description d'une phrase par action du manifeste) ; Historique à cinq groupes de statut, fenêtre de 14 jours, vue par action, filtre Sujet, paramètre principal et sujet sur chaque ligne, raccourcis dans la palette.
- Modèle par défaut selon l'action (#81) : clé `defaultModel` (Sonnet), Haiku pour la lecture, Opus réservé au raisonnement lourd, choix du modèle au lancement. Grille déjà posée dans les manifestes d'AgentPO et d'AgentQA le 25 novembre 2026.
- iZy en tenue de Noël (#82), avant le 15 décembre : #82 livrée (ADR-0035) : bonnet et répliques de saison du 1er au 31 décembre, guirlande sous la barre haute, courte neige à l'inbox zero, interrupteur dans le menu d'iZy et commande de la palette.

Critère de sortie : Arnaud reprend un sujet depuis iZy OS à l'étape où il l'avait laissé.

État : livré le 1er décembre 2026 (#36 à #40, #30, #38, #76, #78, #79, #81, #82, #98, #101, #133 ; ADR-0029 à 0037, 0042, 0044 et 0045). #81 reste en Stand by pour deux vérifications d'usage (run réel de refinement-council, coût par action le 7 décembre) ; preuve réelle d'un run `contexte_sujet` faite le 1er décembre (product-spec, PDF lu, aucun refus de permission) ; #134 (retrait de l'include `providers/specs-reader`, AgentPO déclare les deux actions) livrée le 1er décembre (PR #137). Bilans : `docs/sessions/2026-12-01-etat-des-lieux-pieces-jointes.md`, `docs/sessions/2026-12-01-etat-des-lieux-pj-au-lancement.md`.

### M8 — Décider et apprendre

- Boîte « À décider » unique (propositions, questions, recettes), validation en lot.
- Mesure de qualité par action (jauges de #8 incluses) et réinjection des corrections côté fournisseur.
- iZy : résumé d'un CR en une phrase, produit par l'agent dans son message final ; ton modulé selon l'historique (#9).
- Échelle d'autonomie : jamais au-delà de « toujours demander » pour une écriture externe sans accord explicite.

Critère de sortie : une action promue passe en automatique après 5 validations propres, et les corrections d'Arnaud se lisent dans le run suivant.

État : livré le 2 décembre 2026 (#41, #42, #43, #44, #9 ; ADR-0038, 0039, 0046, 0047 et 0048). Critère de sortie tenu le 2 décembre (preuve de #44) ; résumé d'un CR et ton d'iZy prouvés par un run réel le même jour. Bilans : `docs/sessions/2026-12-02-etat-des-lieux-autonomie.md`, `docs/sessions/2026-12-02-etat-des-lieux-resume-izy.md`.

### M9 — Autonomie

- Sonde d'événements Jira (Haiku, toutes les heures en heures ouvrées), garde-fous : 10 runs automatiques par jour, anti-doublon, interrupteur « pause autonome ». #7 y est rattachée.
- Rituels préparés depuis l'agenda Outlook : point release et suivi QA, planning ou revue de sprint, points parties prenantes.
- Écran « Aujourd'hui ».
- Planifier une action ou changer sa fréquence depuis l'IHM (#75, remplace #10) : le Planificateur Windows reste la vérité, modèles de fréquence, tâches `\izy-os\` seules, actions sans paramètre ou à date (vide = prochaine séance, résolue par le fournisseur).
- Collecte automatique du contexte d'un sujet (SharePoint, mail, Notion, Teams) par une action du fournisseur, à la demande ou planifiée, liens proposés puis validés avant d'entrer dans le sujet (#77).

Critère de sortie : un ticket entrant ou une réunion à venir produit un brouillon dans la boîte « À décider » sans que personne lance rien.

État : commencé. #45 (garde-fous, ADR-0050) et #75 (planification depuis la fiche, ADR-0051) livrées le 3 décembre 2026 (PR #152) et prouvées par des runs réels le même jour ; défauts d'affichage corrigés par #153 (PR #154). #46 (sonde d'événements Jira, ADR-0052) et #77 (collecte du contexte d'un sujet, ADR-0053) livrées le 3 décembre 2026 (PR #156, ouro84/agentpo#154) ; preuves réelles à faire par Arnaud. #47 (rituels préparés depuis l'agenda, ADR-0054) livrée le 3 décembre 2026 avec #158 (barre haute, PR #160, ouro84/agentpo#178) ; tour réel de la sonde d'agenda fait le soir même (lecture seule prouvée, aucune réunion de rituel dans la fenêtre) ; preuve de bout en bout attendue le 14 décembre (sprint review du 15), sonde à planifier par Arnaud. #48 (écran « Aujourd'hui », ADR-0055) livrée le 3 décembre 2026 (PR #162, ouro84/agentpo#198) et prouvée le soir même sur les vraies données (agenda et attentes Jira lus en Haiku, écran à 1440 et 375 px). #7 (runs cloud rapatriés, ADR-0056) livrée le 4 décembre 2026 (PR #166, ouro84/agentpo#209) et prouvée le jour même : un passage de la routine sur claude.ai, serveur arrêté, rapatrié en run `OK` rangé comme un run local. #159 (suivi post-livraison d'un sujet, ADR-0057) livrée le 4 décembre 2026 (PR #186, ouro84/agentpo#226 et #227) et prouvée le soir même : suivi ouvert sur un sujet réel livré, premier relevé Datadog affiché sur sa fiche ; relevé hebdomadaire planifié le jeudi à 10:00. Toutes les issues de M9 sont livrées ; le critère de sortie attend la preuve de bout en bout de #47 (14 décembre). Bilans : `docs/sessions/2026-12-03-etat-des-lieux-garde-fous-planifier.md`, `docs/sessions/2026-12-03-etat-des-lieux-sonde-collecte.md`, `docs/sessions/2026-12-03-etat-des-lieux-agenda-rituels.md`, `docs/sessions/2026-12-03-etat-des-lieux-aujourdhui.md`, `docs/sessions/2026-12-04-etat-des-lieux-runs-cloud.md`, `docs/sessions/2026-12-04-etat-des-lieux-suivi-post-livraison.md`.

### M10 — Partage

- Prompt d'installation et prompt de mise à jour dans le README, pour Claude Code ou Cowork. Pas d'installeur script.
- `runs/` par poste et renommage complet des identifiants techniques, avec migration des tâches planifiées (#51, ADR-0066). Livrée le 9 décembre 2026 (PR #236), poste d'Arnaud migré le soir même ; script de migration retiré après usage (#242).
- Fédération générale des manifestes : chaque fournisseur déclare ses actions, pas seulement AgentPO (#11, ADR-0062). Livrée le 9 décembre 2026 (PR #219, ouro84/agentpo#236), bascule et preuve réelle faites en production le même jour.
- Avatars d'iZy au choix (#83) : 5 avatars SVG (robot, renard, ours, Claude, axolotl), même grammaire de mines, choix gardé dans les préférences du navigateur. Livrée le 2 décembre 2026 (PR #147, ADR-0049).

Critère de sortie : Laurent installe iZy OS sur son poste avec le seul prompt du README.

## V1.x

Fermée le 25 novembre 2026 : tout est réparti dans les jalons V2. Le spike trigger claude.ai (#7) et `schedule sync` sont en M9 (`schedule sync` remplacé par #75), les jauges (#8) et le résumé iZy (#9) en M8, la fédération des manifestes (#11) en M10.

## Plus tard, sous condition

- Runner cloud complet (exécution PC éteint), avec alertes Teams.
- Conversation interactive avec un agent dans le dashboard.
- Ordonnanceur propre : seulement si un gain concret dépasse le coût de remplacer le Planificateur Windows (ADR-0004).
