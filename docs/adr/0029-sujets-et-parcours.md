# ADR-0029 — Sujets et parcours : un dossier par sujet, des parcours déclarés par le fournisseur

Statut : Acceptée · 24 novembre 2026

Issue #36 (M7), décisions D5 à D13 du grilling du 24 novembre 2026. Précise ADR-0001, ADR-0003, ADR-0010, ADR-0012, ADR-0013, ADR-0015 et ADR-0026 sans les remplacer. Plan : `.paul/phases/08-sujets/36-sujets-PLAN.md`.

## Contexte

Un run d'iZy OS ne sait pas à quoi il sert. Une spec, un refinement, une recette et une release du même ticket sont quatre runs sans lien, que seul Arnaud relie en mémoire ; quand il revient sur un sujet après une semaine, il refait l'enquête dans l'historique. Le critère de sortie de M7 est qu'il reprenne un sujet depuis iZy OS à l'étape où il l'avait laissé.

Deux savoirs se rencontrent : le suivi d'un sujet (son titre, ses liens Notion et Jira, ses runs) appartient à l'OS ; l'enchaînement des étapes d'un travail (spec, testabilité, refinement, recette…) est un savoir métier, qui appartient au fournisseur (ADR-0001). Les contraintes de l'OS restent : fichiers = vérité (ADR-0003), un seul écrivain par fichier (ADR-0010), données synchronisées non fiables (ADR-0015), rien en dur (ADR-0026), et le comportement de `run`, `continue`, du worker et du serveur inchangé pour un run sans sujet pendant l'observation de M5.

## Décision

### Le sujet

- **Un dossier par sujet** : `<subjectsDir>/<id>/sujet.yaml`. `subjectsDir` est une nouvelle clé de la configuration (ADR-0026), défaut `<racine>\sujets` à côté de `runs\`, surchargée par `AGENTICOS_SUBJECTS_DIR` (tests, même priorité que `AGENTICOS_RUNS_DIR`). Le dossier `sujets/` est ignoré par git comme `runs/`.
- **Identifiant** : le nom du dossier, slug figé à la création, motif `^[a-z0-9][a-z0-9-]{0,63}$`, jamais un nom de périphérique Windows (`con`, `nul`, `com1`…). Il n'est pas répété dans le fichier : une seule source.
- **Contenu de `sujet.yaml`** : `titre` (une ligne, 120 caractères au plus), `parcours` (id d'un parcours), `notion` (URL http ou https de l'item, chaîne vide pour un sujet local), `jira` (liste de clés, 20 au plus, motif `^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,8}$`), `documents` (liste de `{ titre, url }`, URL http ou https sans identifiants), `statut` (`actif` ou `clos`), `createdAt` (ISO). Un champ fautif parmi `titre`, `parcours`, `statut` rend le sujet illisible ; une clé Jira, un document, `notion` ou `createdAt` fautif est ignoré avec un avertissement, le sujet reste utilisable. Une clé inconnue est ignorée avec un avertissement.
- **Lecture** comme la configuration : 64 Ko au plus, UTF-8 (BOM accepté, UTF-16 refusé avec un message), YAML à clés uniques, alias bornés ; un dossier ou un fichier qui est un lien symbolique ou une jonction est refusé (le dossier est synchronisé, donc modifiable par un tiers).
- **Écrivains** (ADR-0010) : `agenticos sujet new` crée le dossier en exclusif (`mkdir` non récursif : un id déjà pris est refusé, deux créations simultanées ne s'écrasent jamais) puis écrit `sujet.yaml` par écriture atomique. Ensuite, Arnaud modifie le fichier à la main (statut, documents, clés). Le serveur ne l'écrit jamais en #36 ; le worker non plus.
- **CLI** : `agenticos sujet new --titre … --parcours <id> [--notion URL] [--jira CLE …] [--id slug]` (slug déduit du titre si absent : minuscules, accents retirés, tout autre caractère en `-`, 64 caractères au plus) refuse un parcours inconnu du registre, un id pris ou invalide ; `agenticos sujet list` liste les sujets et signale les fichiers illisibles.

### Le rattachement d'un run

- **Explicite** : `agenticos run <action> --sujet <id>`, et le champ `subjectId` de `POST /api/runs` que le serveur transmet en `--sujet`. Le CLI fait foi : id hors motif, sujet absent, illisible ou `clos` → code 2, aucun run créé. `createRun` écrit `subjectId` dans `meta.json`, champ de lien au sens d'ADR-0012 : écrit une fois, jamais modifié. `sujet` devient un nom réservé du CLI (`CLI_FLAG_NAMES`) : aucune action ne peut déclarer un paramètre de ce nom.
- **Hérité** : Rejouer (`--replay-of <id>`, sans `--sujet`) et Continuer (`continue`, avec ou sans `--allow`) reprennent le `subjectId` du run d'origine. Lu dans un `meta.json`, donc revalidé (motif, sujet présent et lisible) avant d'être écrit ; un sujet disparu ou illisible donne un run non rattaché, avec un avertissement sur la sortie d'erreur, jamais un refus. Un sujet `clos` s'hérite : continuer un travail clos reste permis. Un `--sujet` explicite l'emporte sur l'héritage.
- **Compatibilité** : `subjectId` n'est écrit que pour un run rattaché ; un run sans sujet garde un `meta.json` de même forme qu'avant. Les lecteurs traitent un champ absent comme `null`. `schemaVersion` reste 1 : le champ est facultatif et additif, comme `questions` ou `prepare` avant lui. La clé d'anti-doublon (ADR-0011) ne change pas.
- **Déduit** : à la lecture, le serveur rattache un run sans `subjectId` dont une valeur de paramètre vaut exactement (casse comprise) une clé Jira d'un seul sujet, actif ou clos. Plusieurs sujets candidats : aucun rattachement, ambiguïté affichée sur le CR et dans la liste des sujets. Le rattachement déduit n'est jamais écrit, ni hérité par Rejouer ou Continuer (la suite le retrouve par ses propres paramètres). L'interface distingue toujours explicite et déduit.

### Le parcours

- **Déclaré par le fournisseur**, dans son manifeste, bloc de premier niveau `parcours` (liste). Un parcours : `id`, `label`, `etapes`. Une étape : `{ id, label, action?, apres?, params? }`.
- **Graphe** : l'ordre de la liste donne le chemin principal et l'entrée est la première étape. `apres` liste les prédécesseurs d'une étape ; présent, il est complet et remplace le prédécesseur implicite ; absent, le prédécesseur est l'étape précédente de la liste (aucun pour la première). Les cycles sont permis : un retour est une révision.
- **Jalon** : une étape sans `action`. Une étape dont l'action est introuvable au registre, ou de runner `cloud-trigger`, devient un jalon avec un avertissement (cas d'un fournisseur non inclus) ; le parcours reste valide.
- **Chargement (R4)** : ids de parcours uniques dans tout le registre (le second est ignoré, comme une action), ids d'étape uniques dans le parcours, `apres` vers une étape connue du même parcours, formes et bornes ; toute faute de ce type est une erreur avec sa ligne et écarte ce parcours seul. Ce qui dépend d'un autre manifeste (action présente, paramètre déclaré par l'action) est vérifié une fois tout le registre chargé et ne donne qu'un avertissement : l'étape devient jalon, ou l'entrée de `params` est ignorée. Une étape que l'entrée n'atteint pas est signalée par un avertissement.
- **Modèles de `params`** : `params` associe un nom de paramètre de l'action à un texte où seuls `{{sujet.titre}}` et `{{sujet.jira}}` sont permis. `{{sujet.titre}}` vaut le titre ; `{{sujet.jira}}` vaut la première clé de la liste `jira` (la clé principale), vide si la liste est vide. Une valeur qui devient vide n'est pas proposée (le défaut du paramètre reste). Ces valeurs ne font que préremplir le formulaire de lancement : elles repartent par `POST /api/runs` et repassent la validation des paramètres (`resolveParams`, motifs) comme une saisie. `sujet.yaml` reste une donnée modifiable, jamais une source de droits ni d'argument pour claude.

### L'affichage (#36)

- Badge du sujet sur le compte rendu d'un run (explicite, déduit, ambigu ou introuvable, chacun écrit en clair) ; page d'un sujet (titre, liens Notion, Jira et documents, étapes du parcours avec leur action ou « jalon », runs rattachés) ; liste simple des sujets ; champ « Sujet » facultatif au lancement (sujets actifs), qui préremplit les paramètres quand l'action est une étape du parcours du sujet. Une clé Jira devient un lien si la configuration donne `jiraBrowseUrl` (préfixe http ou https), sinon elle s'affiche en texte : aucune adresse Jira dans le code.
- Le serveur relit `subjectsDir` à la demande, sans état qu'il ne puisse reconstruire (ADR-0003) : liste du dossier et signature `stat` de chaque `sujet.yaml`, fichier relu seulement s'il a changé. Il écoute toujours sur 127.0.0.1, routes derrière la garde Host/Origin existante.

## Conséquences

- Un run sans sujet se lance, se rejoue, se continue et s'écrit exactement comme avant ; les tâches planifiées de M5 ne voient aucune différence.
- Deux copies du code (production dans OneDrive, worktree de développement) ont chacune leur `<racine>\sujets` tant que `subjectsDir` n'est pas configuré : un sujet créé depuis le worktree n'est pas vu par le serveur de production. Le fichier de configuration d'Arnaud doit porter `subjectsDir` avant le premier usage réel.
- Une action qui déclarerait un paramètre `sujet` est désormais en erreur au chargement ; aucun manifeste n'en a au 24 novembre 2026 (AgentPO, AgentQA, specs-reader, brief-matinal).
- Le parcours d'AgentPO (discovery, spec, testabilité, refinement, ready, recette, release, livré, post-mortem) vit dans `AgentPO/.agenticos/actions.yaml` ; l'étape testabilité pointe vers une action d'AgentQA : si AgentQA n'est pas inclus, elle devient un jalon avec un avertissement.
- La déduction peut rattacher un run dont un paramètre vaut par hasard la clé d'un sujet ; c'est accepté, l'interface le marque « déduit ». Une liste de clés dans un seul paramètre (`IDT-1,IDT-2`) ne déduit rien : la règle est l'égalité exacte.
- Les cycles n'ont aucun effet en #36 (liste des étapes) ; la frise de #39 devra les dessiner sans boucler.
- Le formulaire de création du dashboard (#38) passera par `agenticos sujet new` lancé par le serveur, comme un run : le serveur restera sans écriture dans `sujets/`.
- Changer le statut, les documents ou les clés d'un sujet se fait à la main dans `sujet.yaml` en #36 ; une clé Jira ajoutée rattache aussitôt par déduction les runs passés qui la portent.

Complétée par ADR-0044 (pièces jointes, 30 novembre 2026).
