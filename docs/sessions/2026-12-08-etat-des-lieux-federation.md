# État des lieux — fédération des fournisseurs (#11), 8 décembre 2026

## Fait

- **Cadrage** : grilling D387 à D400 (`.paul/phases/11-partage/11-grilling.md`), plan `11-federation-PLAN.md`, ADR-0062, PRD § 6.26 (R215 à R222), guide « Déclarer un fournisseur » (`docs/guide/14-declarer-une-action/05-declarer-un-fournisseur.md`), invariant ajouté au CLAUDE.md.
- **Code** (branche `feat/11-federation`, une PR pour le lot) :
  - clés `providers` et `providerRoots` de `config.yaml` ;
  - découverte, accord et dédoublonnage (`src/federation/`), registre du poste par `loadPosteRegistry` ;
  - `agenticos fournisseur accepter|refuser --dossier`, seul écrivain de `state/fournisseurs.json` ;
  - route `POST /api/providers` (dossier de l'instantané, jamais du corps) et encart « Fournisseurs à accepter » ;
  - santé : `fournisseurs` et `planificateur:action-inconnue:<tâche>` ;
  - `drift` permis dans le manifeste d'un fournisseur chargé (D400).
- **Registre du code** : `actions.yaml` ne garde que la plomberie et `providers/notion-sujets`. AgentPO, AgentQA, `providers/brief-matinal` et le `drift` en sortent. Le test du manifeste cloud-trigger lit désormais une fixture neutre (`test/fixtures/registry/cloud-trigger/`).
- **AgentPO** : branche `feat/11-drift-fournisseur`, un commit local qui déclare le `drift` dans `AgentPO/.agenticos/actions.yaml`. Rien n'est poussé.

## Décisions

- Un découvert non chargé a pour état sa décision ; `invalide` est réservé à ce qui doit charger.
- Avant l'accord, seul le manifeste est lu (256 Ko, aucun include suivi).
- Un découvert refusé ne participe pas au dédoublonnage.
- Fédération limitée au registre de la configuration du poste.

## Procédure de bascule du poste d'Arnaud

À faire dans cet ordre, hors créneaux de routines. Le geste d'Arnaud : tant que `providers:` n'est pas dans `config.yaml`, le nouveau code ne charge ni AgentPO, ni AgentQA, ni le brief.

1. Fusionner la PR AgentPO du `drift` (`feat/11-drift-fournisseur`).
2. Copier le brief : le contenu de `providers/brief-matinal` (conservé hors dépôt par la session) vers `%USERPROFILE%\.agenticos\fournisseurs\brief-matinal`.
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
   - la liste `undeclared` identique à celle d'avant la bascule (le `drift` vient maintenant du manifeste d'AgentPO).
6. Lancer `brief-etat` : il doit finir `OK`.
7. Contrôler qu'aucune tâche planifiée ne remonte `planificateur:action-inconnue:<tâche>` dans la santé.

## Preuve réelle prévue

Un dossier factice `<parent>/essai-fournisseur/.agenticos/actions.yaml` apparaît « à accepter » ; accepté, son action se lance ; refusé, il se tait. À faire après la fusion, sur la production.

## Ce qui reste

- Revue finale (diff et sécurité : accord, ligne de commande du launcher, chemins découverts), `npm run ci` lancé seul, PR AgenticOS, puis PR AgentPO.
- La ligne M10 de la roadmap ne passe à « livrée » qu'après la fusion et la bascule.
- Le texte d'interface de l'encart reste à figer avec la maquette (lot 6).
