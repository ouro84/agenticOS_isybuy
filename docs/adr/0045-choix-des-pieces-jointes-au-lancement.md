# ADR-0045 — Choix des pièces jointes d'un sujet au lancement d'un run

Statut : Acceptée · 1er décembre 2026

Issue #133 (M7), grilling du 1er décembre 2026. Précise ADR-0044 sans la remplacer : la règle « le contexte liste toutes les pièces du sujet » devient « le contexte liste les pièces choisies au lancement », et l'interdiction de `contexte_sujet` avec `skill` est levée. Précise aussi ADR-0012 (champs de lien de `meta.json`) et ADR-0029 (héritage par Rejouer et les suites). Plan : `.paul/phases/08-sujets/133-pj-au-lancement-PLAN.md`.

## Contexte

#76 a livré les pièces jointes d'un sujet et la clé `contexte_sujet`. Le 1er décembre, Arnaud a déposé un PDF dans un sujet et n'a pas pu s'en servir dans un run de product-spec : aucune action ne déclare la clé, et ADR-0044 la refuse avec `skill`, le mode de presque toutes les actions d'AgentPO. Il veut aussi choisir, au lancement, quelles pièces du sujet partent avec le run : un sujet peut porter des documents sans rapport avec l'étape en cours, et chaque pièce citée coûte des jetons si l'agent la lit.

## Décision

### Sélection au lancement

- Quand l'action déclare `contexte_sujet` et qu'un sujet est choisi, le formulaire de lancement liste les liens puis les fichiers du sujet en cases à cocher, **aucune cochée par défaut**. Rien de coché : aucun bloc, aucun `--add-dir`, le run part comme une action sans contexte.
- Une pièce s'identifie par une chaîne : `pj:<nom du fichier>` ou `lien:<url>`. 50 pièces au plus par run.
- **API** : `POST /api/runs` accepte `pieces: string[]` (refusé en 400 si l'action ne déclare pas `contexte_sujet`, s'il n'y a pas de `subjectId`, si une entrée est hors forme ou s'il y en a plus de 50). Le serveur transmet chaque entrée par `--piece=<entrée>`, valeur collée à son option.
- **CLI** : `agenticos run <action> --sujet <id> --piece=pj:<nom> --piece=lien:<url> …`. Le CLI fait foi : action sans `contexte_sujet`, sujet absent, entrée hors forme, fichier absent du listing de `pj/` ou lien absent de `documents` → code 2, aucun run créé.
- **`meta.json`** : nouveau champ de lien `subjectPieces: string[]`, écrit une fois par `createRun`, seulement s'il n'est pas vide (un run sans pièce garde un `meta.json` de même forme qu'avant ; `schemaVersion` reste 1, champ facultatif et additif comme `subjectId`). Les lecteurs traitent un champ absent comme une liste vide.

### Le contexte du run

- Le worker passe à `subjectContextFor(subjectId, pieces)` la liste relue dans `meta.json`, donnée modifiable (ADR-0015) : chaque entrée est revalidée contre le listing de `pj/` et les `documents` du sujet **au moment du run** ; une pièce disparue est retirée du bloc, qui le dit en une ligne (« 1 pièce choisie n'existe plus »). Aucune entrée ne passe dans la ligne de commande de `claude`.
- Le bloc ne cite que les pièces choisies. **La sélection ne fait que lister** (choix d'Arnaud) : si au moins un fichier est choisi, tout le dossier `pj/` du sujet est ouvert par `--add-dir`, comme en #76 ; l'agent peut lire une pièce non cochée s'il la trouve. Seulement des liens choisis : pas de `--add-dir`.
- **`skill`** : `contexte_sujet` est permis. Avec `skill` (nommé), le bloc va à la fin du prompt système ajouté (`system-prompt.md`, après le préambule et la consigne commune du mode skill) ; l'entrée standard reste `/skill <arguments>`. Placé après les arguments, le bloc deviendrait une partie de `$ARGUMENTS` : un skill qui attend une clé seule (révision, consolidation, specs-reader) lirait mal son mode (constat de la revue du 1er décembre). Avec `prompt`, `prompt_file` et `skill_file`, le bloc va en fin de consigne, avant le rappel final de `skill_file`. L'interdiction d'ADR-0044 recopiait celle de `prepare` (ADR-0019), qui ajoute du texte avant la commande. Un run réel le prouve (voir Conséquences).

### Rejouer et suites

- **Rejouer** (`--replay-of`, sans `--piece`) reprend `subjectPieces` du run d'origine, revalidé ; des `--piece` explicites l'emportent. Le formulaire de Rejouer pré-coche la sélection d'origine, modifiable.
- **Continuer et Autoriser et continuer** reprennent `subjectPieces` du parent, revalidé : même session, mêmes pièces.

### Les actions concernées

- `contexte_sujet: true` sur les actions liées à un travail : chez AgentPO, product-spec, revision-spec, consolidation-spec, regeneration-spec, product-maquette, refinement-council, product-recette, product-doc, product-reponse, product-release, product-anomalies, product-roadmap, product-usage, rituel-sync-po, rituel-refinement-pm, rituel-sprint-planning ; chez AgentQA, qa-testabilite ; dans ce dépôt, specs-reader-dossier et specs-reader-ticket.
- Restent sans : les routines planifiées et les actions de l'OS (audit-hygiene, collecte-reporting, fin-de-sprint, rafraichissement-graphe, veille, notion-todo, brief-etat, proposer-sujet-notion).
- `scripts/lire_document.py` d'AgentPO (PDF de plus de 10 pages, `.xlsx`) accepte aussi le dossier des sujets d'iZy OS, à côté de `Projets/Specs` et d'AgentPO.

### Ce qui ne change pas

Une action sans `contexte_sujet`, ou un run sans pièce choisie, garde instantané, consigne, `system-prompt.md`, `meta.json` et arguments `claude` identiques à l'octet (empreintes `test/fixtures/m5/`). L'anti-doublon d'ADR-0011 ne regarde pas la sélection. Le dépôt, l'écrivain `sujet attach` et la fiche du sujet d'ADR-0044 ne changent pas.

## Conséquences

- Un run de #76 déclarant `contexte_sujet` sans sélection aurait reçu toutes les pièces ; aucune action ne déclarait la clé avant cette décision : aucun run existant ne change de comportement.
- Choisir des pièces coûte un geste à chaque lancement (rien n'est coché par défaut). Rejouer et les suites le reprennent.
- La sélection n'est pas une frontière de sécurité : `--add-dir` ouvre tout `pj/`. Elle règle ce que l'agent lit d'abord et ce qu'il cite.
- **Preuve réelle** : un run de product-spec sur le sujet Vinci pointage des incidents, PDF coché, lancé depuis une tâche planifiée ponctuelle (ADR-0020), doit lire le PDF par le bloc et `--add-dir`, sans `permission_denials` ; il prouve aussi le bloc après une commande `/skill`.
- **Dépendance AgentPO** : les manifestes et le script vivent dans AgentPO (PR sur `master`). La copie OneDrive d'AgentPO, que lit le serveur de production, était le 1er décembre sur une branche de travail (`feat/specs-reader-skill-144`) : les actions d'AgentPO ne déclarent `contexte_sujet` en production qu'une fois cette copie remise sur `master` à jour. Le même chantier #144 d'AgentPO déplace specs-reader dans AgentPO : la clé posée ici sur `providers/specs-reader` le suivra.
