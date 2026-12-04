# État des lieux — suivi post-livraison d'un sujet (#159), 4 décembre 2026

## Fait

- **Cadrage** :
  - grilling D370 à D386 (`.paul/phases/10-autonomie/159-grilling.md`), sans plan PAUL, sur décision d'Arnaud ;
  - ADR-0057, PRD § 6.24 (R201 à R210) ;
  - guide : section « Le suivi post-livraison » (`docs/guide/13-suivre-un-sujet/22-le-suivi-post-livraison.md`) ;
  - invariant ajouté au CLAUDE.md.
- **Maquette** (`/impeccable:impeccable shape`) validée par Arnaud avant le code : `docs/design/suivi-159/`. Elle montre un encart sur la fiche du sujet et l'écran enfant `/sujets/<id>/suivi`. Quatre états : en cours, premier relevé, clos avec bilan, périmètre en attente.
- **Code** :
  - PR #186 (merge 66a2049) :
    - rôle `fournit: releves` avec `contexte_sujets: suivis` ;
    - bloc `releves` validé comme une donnée non fiable ;
    - `suivi.json` dans le dossier du sujet, dont le seul écrivain est `src/subjects/followup.ts`, appelé par le worker et par `agenticos sujet suivi clore` ;
    - route de clôture passant par le launcher ;
    - encart, écran et bloc sur la page du run.
  - Côté AgentPO, ouro84/agentpo#226 :
    - mode `suivi` de `usage_calc.py` ;
    - action `suivi-livraison` ;
    - événement `livraison` de `sonde-jira`.
  - Puis ouro84/agentpo#227 : la consigne ne portait pas `{{version}}`.
- **Revue finale opus** : 1 bloquant, 5 importants et 14 mineurs, tous corrigés. Les principaux :
  - `resume` et `source` nuls faisaient planter la fiche ;
  - `releves` était absent de `GET /api/runs/:id` ;
  - deux `await` manquaient dans le worker ;
  - une réécriture perdait les livraisons écartées ;
  - la mini-courbe n'était pas indexée par lundi ;
  - les gestes masqués valaient 0 au lieu de null ;
  - l'action héritait des règles `allow` Bash du poste ; elle a maintenant `setting_sources: [project, local]` ;
  - les gestes hors spec ne sont plus gardés que s'ils figurent dans `correspondances.tsv` ;
  - aucun texte venu de Jira ou de Notion ne passe plus en argument Bash : il passe par `--entree-json`.
- **Vérification visuelle** sur données factices (configuration temporaire, jamais la production) :
  - 1440 px en clair et en sombre, 375 px sans débordement ;
  - sélecteur de livraison (défaut de l'URL corrigé), suivi clos avec bilan, premier relevé, périmètre en attente.
- **CI locale** verte : 5 135 tests, 0 échec, build OK. La CI des PR a été contournée, sur accord d'Arnaud, puisque la CI locale était verte.
- **Production** : livrée à 23 h 28 (pas de run en cours, hors créneaux) :
  - pas de `npm ci`, les dépendances n'ayant pas changé ; `node_modules` est toujours une jonction ;
  - tâche `\AgenticOS\serveur` relancée ;
  - action `suivi-livraison` chargée.
- **Planification** : `\AgenticOS\suivi-livraison`, chaque jeudi à 10:00, accord d'Arnaud. Premier passage le 10 décembre.

## Preuve réelle

- Aucun sujet actif n'avait de ticket livré. Avec l'accord d'Arnaud, j'ai créé le sujet `administration-des-roles-creer-le-role` sur IDT-16892 (bouton « Créer le rôle »), livré en R2026.07.00.06 (id 13353, MEP le 19 novembre).
- 1er run, `20261204-233037-suivi-livraison-bdb4` : `OK` sans rien relever. La consigne ne recevait pas le paramètre `version` ; corrigé par ouro84/agentpo#227.
- 2e run, `20261204-233350-suivi-livraison-ed5d` : `OK` en Sonnet, 0,67 $ :
  - suivi ouvert, périmètre `app/core/views/organization/editroles.php` et geste « Créer le rôle » ;
  - 8 semaines de référence (8 à 17 sessions par semaine), semaine 1 du 23 novembre : 7 sessions, 7 utilisateurs ;
  - `suivi.json` écrit par le worker ;
  - fiche du sujet : l'encart montre « R2026.07.00.06 · MEP le 19 nov. · semaine 1 sur 12 » et la phrase du relevé ;
  - l'écran du suivi affiche « Pas assez de recul » avec les trois chiffres et la courbe.
- Les connecteurs Datadog et Jira ont répondu avec `setting_sources: [project, local]` : la correction I4 de la revue est prouvée.

## Où en est le projet

- #159 est livrée et prouvée. M9 garde son critère de sortie, en attente de la preuve de bout en bout de #47 (14 décembre).

## Ce qui reste

- **Suivi de preuve** : la page des rôles est très peu fréquentée et le geste « Créer le rôle » reste sous le seuil de 5 sessions. Le suivi dira peu de chose. À Arnaud de le garder ou de le clore (« Clore le suivi » sur l'écran).
- **Ouverture par la sonde** : la requête JQL des versions livrées et l'événement `livraison` attendent la prochaine fixVersion livrée qui touche un sujet actif.
- **Clients** : l'attribut client de Datadog n'est pas identifié ; `clients` reste à null.
- **Gestes hors spec** : seuls ceux de la colonne `actions` de `correspondances.tsv` sont gardés. Il faut y ajouter les libellés à suivre.
- **Affichage** : une part d'écran de 0,01 % s'affiche « 0,0 % ». Une décimale de plus serait utile sous 0,1 %.
- **Garde au registre** : un paramètre déclaré qu'aucun `{{param}}` de la consigne ne cite passe sans avertissement. C'est ce qui a coûté le premier run de preuve.
