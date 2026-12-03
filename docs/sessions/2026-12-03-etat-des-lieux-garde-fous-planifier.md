# État des lieux — garde-fous des départs automatiques (#45) et planification depuis l'IHM (#75), 3 décembre 2026

## Fait

- **#45 et #75 livrées ensemble** :
  - PR #152, fusion `47be21c` ;
  - ADR-0050 (D271 et suivantes) et ADR-0051 (D283 et suivantes) ;
  - PRD jusqu'à R156, guide utilisateur ;
  - maquettes `docs/design/garde-fous-45/` et `docs/design/planifier-75/` ;
  - plans `.paul/phases/10-autonomie/`.

  Côté AgentPO : la date vide d'un rituel vaut la prochaine séance (ouro84/agentpo#153).
- **#45** :
  - `agenticos run --declencheur <source> --evenement <clé>` contrôle, sous le verrou de la file : la pause, la clé (90 jours, une par action), le plafond `autoRunsPerDay` (10 par défaut) et la lecture complète de `runs/`. Codes de sortie 4 et 5.
  - Une pastille dans la barre haute de tous les écrans. Elle met en pause et reprend d'un clic.
  - Marque et filtre « Auto » dans l'historique.
  - Un run sans `--declencheur` reste identique à l'octet (`test/fixtures/m5/`).
- **#75** :
  - `agenticos schedule set|enable|disable|delete|reprendre` est le seul écrivain des tâches `\AgenticOS\<action>`.
  - Le bloc « Planification » de la fiche d'action propose quatre modèles de fréquence (quotidien, jours ouvrés, hebdomadaire, toutes les N heures dans une plage).
  - Les tâches héritées ou hors modèles sont en lecture seule, avec leur raison.
  - « Reprendre sous \AgenticOS\ » ne laisse jamais deux tâches actives.
- **Vérifications** :
  - Revues opus de code et de sécurité : rien de bloquant.
  - CI locale : 4 457 tests, 0 échec.
  - **Livraison** : mise en production à 10 h 27.
- **#153** (PR #154, fusion `603f6a5`), défauts vus après la livraison :
  - cinq débordements horizontaux, sur Planification, page d'un run, Historique, Qualité et Sujets ;
  - la barre haute à 375 px, et la pastille en pause ;
  - le bouton « Supprimer la tâche » illisible (contraste de 1,02).

  Livrée à 13 h, validée en production par Arnaud.

## Preuve réelle

- **#45**, le 3 décembre avec `notion-todo` :
  - le départ `preuve:1` crée le run `20261203-104752-notion-todo-dc64`, qui finit en `OK` ;
  - relancé avec la même clé, il sort avec le code 4 (« Doublon ») ;
  - en pause, il sort avec le code 5 et ne crée aucun run ;
  - la barre haute, l'historique « Auto » et la page du run le montrent.
- **#75** :
  - la tâche `\AgenticOS\notion-todo` a été créée depuis la fiche ;
  - le Planificateur l'a lancée à 11 h 00 (`LastTaskResult` 0) ;
  - le run `20261203-110000-notion-todo-6981` a fini en `OK` en 41 s.

## Reste

- **« Reprendre » sur une tâche réelle** : à essayer sur une tâche `\AgentPO\` réelle, hors des créneaux de 12 h 45. C'est un geste d'Arnaud.
- **Tâche de test** : `\AgenticOS\notion-todo` tourne chaque jour à 11 h. Arnaud la garde ou la supprime depuis la fiche.
- **Qualité à 561 px** : le taux mord de 10 px sur l'écart avec la colonne voisine, sans la chevaucher. Défaut antérieur, non corrigé.
- **M9 reste ouvert** : sonde Jira (#46), rituels depuis l'agenda Outlook (#47), écran « Aujourd'hui » (#48), collecte du contexte d'un sujet (#77), spike du trigger claude.ai (#7). Critère de sortie : un ticket entrant ou une réunion à venir produit un brouillon dans « À décider » sans que personne lance rien.
