# État des lieux — 1er décembre 2026 au soir : corrections réinjectées (#43)

## Ce qui a été fait

- Grilling en questions interactives (D226 à D237) puis ADR-0046 et plan court `.paul/phases/09-decider/43-corrections-PLAN.md`.
- AgenticOS, PR #139 : clé `corrections` (`true` ou `{ nombre, tel_quel, jours }`) ; `agenticos run` écrit `runs/<id>/corrections/corrections.json` (retouches et rejets, tel quel à part, avant et après par geste) ; le worker ajoute le dossier en `--add-dir` et une ligne fixe en fin de consigne ou du prompt système ; rejouer recalcule, les suites n'ont rien. `proposer-sujet-notion` déclare la clé. Tests d'abord, dont une garde de bout en bout (texte piégé absent des arguments, de l'entrée standard, du prompt système et de `meta.json`, en mode consigne et en skill nommé). Revue opus : 0 bloquant, 1 important et 6 mineurs corrigés. CI locale 3 931 tests, CI GitHub verte en 9 min. Fusionnée et livrée à 22 h 33 (build, serveur redémarré, santé et registre sans erreur).
- AgentPO, ouro84/agentpo#151 : clé sur 12 actions, `connaissance/corrections-izy-os.md`, renvoi dans `CLAUDE.md`, README et décisions. Fusionnée après la livraison d'AgenticOS, copie OneDrive à jour.
- Ligne M7 de la roadmap corrigée (#134 livrée).

## Preuve réelle (critère de M8)

- **Avant** : `20261201-153526-rituel-sprint-planning-ead2`, sans corrections : `A_REPONDRE` sur une question bloquante (« la sélection est-elle bonne ? »), 14 sujets classés par priorité sur 34 candidats, support non généré, 31 min, 1,36 $. Arnaud a répondu avec la note « regarde le sprint OT202649 dans JIRA et embarque tous les tickets qui y sont » (mesure `retouche`).
- **Après** : `20261201-223632-rituel-sprint-planning-a61d`, lancé par Arnaud : fichier de 3 corrections et 1 tel quel, ligne en fin du prompt système. L'agent a lu le fichier et la fiche d'AgentPO, aucun refus de permission. `OK` en 3 min 28, 0,89 $ : les 16 tickets du sprint OT202649 embarqués, support généré d'office, la question de sélection passée en non bloquante. Section « Corrections lues » dans le CR, qui écarte aussi la consigne « on ne génère rien » du 27 novembre comme propre à ce jour-là.

## Ce qui reste

- Les 9 refus mesurés n'ont ni motif ni texte : pour l'agent, un refus nu ne dit que « pas ça ». Le motif au refus (R122) est facultatif.
- Coût de lecture : chaque lancement d'une action déclarante lit tous les `meta.json` de `runs/` (90 ms à 287 runs). Filtre à ajouter si le nombre de runs le demande (ADR-0046, Conséquences).
- #44 (échelle d'autonomie) peut s'appuyer sur la définition de « retouché » d'ADR-0039 et la liste `telQuel`.
- Worktrees `C:\dev\agenticos-43` et `C:\dev\agentpo-43` à retirer.
