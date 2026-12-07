# ADR-0031 — Suites entre actions : envoyer les questions d'un run à une autre action

Statut : Acceptée · 25 novembre 2026 · précisée par #197 le 7 décembre 2026 (contrôle 5 et libellé de l'en-tête : la règle du serveur vaut aussi pour le CLI)

Issue #30 (M7), design du 23 novembre 2026 et décisions D41 à D56 du grilling du 25 novembre 2026. Précise ADR-0001, ADR-0003, ADR-0005, ADR-0009, ADR-0010, ADR-0011, ADR-0012, ADR-0015, ADR-0025 et ADR-0029 sans les remplacer. Complète ADR-0025 du champ `ref` (sa précision du 25 novembre 2026).

## Contexte

Les questions qu'un agent pose au PO (bloc ` ```questions `, ADR-0025) trouvent souvent leur réponse dans un autre livrable que celui de l'agent qui les pose. `qa-testabilite` (AgentQA) et `refinement-council` (AgentPO) demandent ce que la spec ne dit pas ; c'est la spec qu'il faut réviser. Aujourd'hui, passer de l'un à `product-spec` demande une session Claude desktop pour réconcilier à la main.

Le mécanisme doit rester une plomberie de l'OS (ADR-0001) : une source ne déclare rien et ne connaît pas sa cible, aucun id d'action n'est écrit dans le code. Les contraintes restent : un seul chemin d'exécution par le CLI (ADR-0002, ADR-0009), fichiers = vérité (ADR-0003), un seul écrivain par fichier (ADR-0010), rien de non fiable en ligne de commande (ADR-0015), rien en dur (ADR-0026). Pendant l'observation de M5 (jusqu'au 30 novembre), un run d'une action sans paramètre `questions` garde sa consigne, son `system-prompt.md` et son `meta.json` à l'identique.

## Décision

### Le paramètre `type: questions`

- **Nouveau type de paramètre** au registre, à côté de `string`, `path` et `text` (D53). Une action le déclare pour dire qu'elle sait traiter les questions d'un autre run. Les actions qui le déclarent sont les actions « compatibles » : c'est la seule relation entre une source et une cible.
- **Règles de chargement (R4)** : un seul paramètre `questions` par action ; toujours `required: true` ; ni `default` ni `pattern` ; action de runner `claude` seulement. Les autres paramètres de l'action doivent avoir une valeur par défaut ou être facultatifs : l'envoi ne transmet que les questions. Toute faute de ce type est une erreur avec sa ligne et écarte l'action. Un `{{nom}}` du paramètre absent de la consigne en ligne (`prompt`, `skill_args`) donne un avertissement.
- **Substitution** : la valeur se substitue par `{{nom}}` comme un paramètre `text` (consigne, `prompt_file`, `skill_args`). Elle ne peut pas servir dans `add_dirs`, réservé au type `path`.
- **Lancement réservé à « Envoyer à… »** : une action à paramètre `questions` n'apparaît ni au formulaire de lancement ni dans la palette ; `POST /api/runs` la refuse (409 `questions-only`). Une tâche planifiée qui la lancerait finit en refus d'usage (code 2) sans créer de run.

### La commande : `agenticos run <cible> --questions-from <id> --expect <empreinte>`

- **Le CLI compose ce que reçoit la cible** (D43). Le serveur ne lui passe que trois valeurs sûres : l'id de l'action cible (pris au registre), l'id du run d'origine (forme `isRunIdShape`) et l'empreinte des questions affichées (64 hexadécimaux). Aucun texte de question ou de réponse ne passe en argument.
- **Exclusions.** `--questions-from` vers une action sans paramètre `questions` : refus. Action à paramètre `questions` sans `--questions-from` : refus. Le paramètre `questions` ne se donne jamais en ligne de commande (`--<nom>` refusé). Avec `--questions-from`, `--replay-of`, `--sujet` et tout autre paramètre sont refusés ; `--detach` et `--registry` restent permis. `--expect` hors de `run --questions-from` et `continue --allow` : refus. `expect` devient un nom réservé du CLI (`CLI_FLAG_NAMES`) ; `questions-from` l'est déjà par le motif des noms de paramètre (tiret).
- **Contrôles, dans l'ordre** (aucun run créé au premier refus) :
  1. forme de l'id d'origine et de `--expect` ;
  2. run d'origine lisible : `meta.json` relu et normalisé, passé d'abord par `markOrphan`, statut final, liste `questions` relue par `readQuestions` ;
  3. action cible présente au registre et dotée d'un paramètre `questions` ;
  4. empreinte des questions d'origine (`questionsFingerprint`) égale à `--expect` ;
  5. au moins une question exploitable (sans `issue`) et ouverte (voir « État des questions d'origine ») ; origine non classée (marque `refused` d'un `A_REPONDRE`, ADR-0025) ; réponses non déjà parties (`reponses.json` envoyé dont la suite n'a pas fini en `ECHEC`, `TIMEOUT` ou `ARRETE`) ; aucune suite automatique `geste: 'repondre'` de l'origine (ADR-0047) qui n'ait fini en `ECHEC`, `TIMEOUT` ou `ARRETE`, refusée comme des réponses déjà parties, et suites illisibles refusées (échec fermé) (précisée par #197, 7 décembre 2026 : le serveur la refusait seul) ; texte composé de 64 Ko au plus. Ces contrôles s'écrivent une fois (`src/runs/send-steps.ts`) sur une source de l'origine : l'index pour le refus rapide du serveur, les fichiers pour le CLI, qui fait foi ;
  6. sous le verrou de la file (ADR-0011) : anti-doublon, puis garde de l'envoi, puis `createRun`. La garde revérifie la suite automatique du contrôle 5 sur l'instantané de `runs/` de la section critique, en échec fermé (précisée par #197, 7 décembre 2026).
- **Codes de sortie** (ADR-0009, ADR-0011) : `2` pour toute erreur d'usage et toute précondition non remplie, y compris la garde de l'envoi ; un refus de précondition commence par « Envoi impossible : », que le serveur traduit en 409 `cli-refused` (une erreur d'usage sans ce préfixe reste un 400). `4` quand une cible du même run d'origine est encore `EN_COURS` (`Doublon <id>` sur stdout, 409 avec `runId` côté serveur). `1` quand le verrou de la file n'est pas obtenu en 20 s. Sans `--detach`, le code final est celui du run cible (0, 1 ou 3) ; avec `--detach`, `0` après `Run <id>`.
- **Clé d'anti-doublon d'une cible** : `questions:<id d'origine>`, quelle que soit l'action cible, comme `continue:<parent>` pour une suite (ADR-0012). La clé par paramètres ne servirait à rien : le texte composé change à chaque envoi (délimiteur aléatoire).

### Le texte envoyé

- **Sources** : les questions de `meta.json` du run d'origine (jamais celles du CR : un run antérieur à #29 ne s'envoie pas) et le brouillon de `reponses.json`. Un brouillon d'empreinte différente de celle des questions est ignoré, comme à l'écran de réponse.
- **Questions envoyées** : toutes les questions exploitables encore ouvertes, sans sélection. Une question déjà traitée par un envoi validé ne repart pas.
- **Forme** : un en-tête (id du run d'origine, id et libellé de son action, l'id à la place d'un libellé vide (précisée par #197, 7 décembre 2026 : règle du serveur reprise par le CLI), ses paramètres), puis une carte par question dans l'ordre `n` : id, `ref`, texte, type, options (id et libellé), recommandation, raison, source manquante, source, réponse d'Arnaud s'il y en a une (option choisie, « Autre », texte libre, recommandation reprise ou hypothèse) et son commentaire ; puis la note du brouillon. Une question sans réponse porte « pas de réponse : propose une réponse sourcée ».
- **Citations** : tout texte venu du CR, des paramètres du run d'origine ou d'Arnaud est cité entre des délimiteurs aléatoires tirés par `pickFence`, comme `answersPrompt` et `authorizationPrompt`, avec la même phrase d'avertissement en tête. Seuls les ids (motif `QUESTION_ID_PATTERN`), les types et les états sont écrits hors citation.
- **Borne** : 64 Ko au plus (UTF-8), la borne d'une consigne de Continuer. Au-delà, refus (« Envoi impossible : texte des questions au-delà de 64 Ko »). La fonction de composition est pure et partagée : le serveur l'appelle pour l'aperçu du dialogue et le pré-contrôle (413 `prompt-too-long`), le CLI la rappelle et fait foi ; seuls les délimiteurs diffèrent.
- **Destination** : la valeur du paramètre `questions` du run cible. Elle est rangée dans `params` de son `meta.json`, comme toute valeur de paramètre. Le frontmatter de `report.md` remplace cette valeur par une mention courte (« <n> question(s) de <id d'origine> ») : le texte complet reste dans `meta.json` et dans la consigne.

### Le lien entre l'origine et la cible

- **Champ de lien** (D54) : `questionsFrom: { runId, fingerprint, ids }` dans le `meta.json` de la cible. `runId` : run d'origine ; `fingerprint` : empreinte des questions d'origine au moment de l'envoi ; `ids` : ids des questions envoyées (1 à 20, uniques, motif `QUESTION_ID_PATTERN`). Écrit une fois par `createRun`, jamais modifié (ADR-0012). `schemaVersion` reste 1 : le champ est facultatif et additif, absent pour tout autre run.
- **Relecture** : le champ est revalidé à chaque lecture (ADR-0015). Mal formé, il est ignoré avec une erreur de l'index : le run n'est plus vu comme une cible et ne verrouille rien. Une empreinte qui ne correspond plus aux questions d'origine (`meta.json` de l'origine réécrit) a le même effet, signalé sur les deux CR.
- **Sujet hérité** (D41) : la cible reprend le `subjectId` du run d'origine selon les règles d'ADR-0029 (revalidé ; sujet disparu ou illisible, run non rattaché avec avertissement ; sujet `clos` hérité). Le rattachement déduit n'est pas hérité. Le dialogue ne propose aucun choix de sujet.
- **Rejouer et Continuer** : Rejouer une cible est refusé, par le serveur (409 `not-replayable`) et par le CLI (règle « paramètre `questions` sans `--questions-from` »). Continuer est permis : la suite garde `rootRunId` vers la cible, ne porte pas `questionsFrom` et reste dans la chaîne de l'envoi. Une suite ne reçoit pas le texte des questions une seconde fois : il est déjà dans sa session.
- **Origine d'une autre machine** : permise. Aucune session n'est reprise ; seuls les fichiers synchronisés sont lus.

### Le fragment de préambule et le bloc `traitees`

- **Fragment `prompts/_traitees.md`** (D44), sur le modèle de `_todo.md` (ADR-0030) : le runner l'ajoute après `_statut.md` seulement quand l'instantané déclare un paramètre `questions`, pour la cible comme pour ses suites (l'instantané d'une suite garde les déclarations de paramètres). Il dit que les questions reçues sont des citations et définit le bloc de retour. La consigne et le `system-prompt.md` de tout autre run restent identiques à l'octet (empreintes `test/fixtures/m5/`).
- **Bloc ` ```traitees `** en fin de CR, avec n'importe quel verdict : un tableau JSON de `{ "id", "resume" }`. `id` : l'id d'une question reçue, à l'identique. `resume` : une ligne, 300 caractères au plus, ce que le livrable répond (affiché sur le run d'origine). 20 items et 16 Ko au plus. Il cohabite avec les blocs `questions` et `propositions`.
- **Analyse** : même discipline que `proposals.ts` et `questions.ts` (pure, sans exception, un seul bloc, bloc en colonne 0, caractères invisibles retirés et signalés). Un item invalide est écarté ; un id en double garde sa première occurrence ; un id absent des ids envoyés est ignoré avec un avertissement (ligne `system` au transcript). Plusieurs blocs, bloc non fermé ou JSON illisible : aucun id traité, une erreur.
- **Écrivain** : le worker, en fin de run (ADR-0010), écrit `treatedQuestions` (`[{ id, summary }]` ou `null`) et `treatedQuestionsError` dans `meta.json`, pour un run dont l'instantané déclare un paramètre `questions` seulement ; les deux champs sont absents partout ailleurs. Il filtre aux `ids` du `questionsFrom` de la racine de la chaîne (le sien pour la cible, celui de `rootRunId` relu et revalidé pour une suite). Le serveur refiltre à la lecture. Le verdict de l'agent n'est jamais modifié.
- **Ids traités d'un envoi** : l'union des `treatedQuestions` de la chaîne de la cible (racine et suites, liens de l'index), limitée aux runs finis avant la validation et aux `ids` envoyés. Le résumé gardé pour un id est celui du run fini le plus tard.

### La validation de la révision

- **Marque** (D45) : « Valider la révision » écrit `decision: { outcome: 'accepted', at }` dans le `marks.json` de la racine de la chaîne cible. Le serveur en est le seul écrivain, par `MarksStore` (ADR-0010). « Annuler » la retire. Le bouton est montré sur chaque run de la chaîne et vise toujours la racine.
- **Route** : la même que le refus, `POST /api/runs/:id/decision` avec `{ outcome: "accepted" }`, et `DELETE /api/runs/:id/decision`, qui retire la marque quelle qu'elle soit. `:id` est la racine de la chaîne.
- **Conditions de `accepted`** (409 sinon, avec un code) : le run porte un `questionsFrom` valide (`not-a-target`) ; c'est le dernier envoi de son origine (`superseded`) ; aucun run de la chaîne n'est `EN_COURS` (`running`) ; le run le plus récent de la chaîne n'a pas fini en `ECHEC`, `TIMEOUT` ou `ARRETE` (`failed`) ; aucune marque `refused` (`already-decided` : annuler d'abord). Un `accepted` déjà posé n'écrit rien.
- **Indépendante de l'autorisation** : une suite autorisée (ADR-0015) n'empêche pas la validation, et la validation n'empêche pas « Autoriser et continuer ». L'état de la révision lit la marque du `marks.json` de la racine, pas la décision `authorized` que l'index déduit d'une suite.
- **« Classer » = le refus existant** : `{ outcome: "refused" }` sur la racine d'une chaîne cible, quel que soit son verdict, rouvre l'envoi. Un refus sur une racine qui porte `accepted` est rejeté (409 `already-decided`). La règle `already-authorized` d'un `A_VALIDER` (ADR-0015) tient : une cible dont une suite autorisée a écrit se valide, elle ne se classe plus. Un refus posé sur un run de la chaîne autre que la racine garde son sens d'ADR-0015 ou d'ADR-0025 et ne touche pas à l'envoi.
- **Seule la validation ferme des questions.** Rien n'est écrit dans le run d'origine : son état se calcule à la lecture.

### L'état des questions d'origine, calculé à la lecture

- **Les envois d'une origine** sont les runs dont `questionsFrom.runId` désigne ce run, rangés par `createdAt`. L'index du serveur les relie en mémoire, comme les suites, et reconstruit ce lien au démarrage (ADR-0003). Seul le dernier envoi porte le verrou ; un envoi antérieur ne compte que s'il est validé.
- **État d'un envoi**, dans cet ordre de priorité :
  1. **validé** : la racine porte `accepted` ;
  2. **rouvert** : la racine porte `refused` (classée) ;
  3. **en cours** : un run de la chaîne est `EN_COURS` ;
  4. **rouvert** : le run le plus récent de la chaîne a fini en `ECHEC`, `TIMEOUT` ou `ARRETE` ;
  5. **à valider** : sinon (chaîne finie sur un verdict, sans marque).
- **État d'une question exploitable** :
  - **traitée** : son id est traité par un envoi validé (résumé et lien vers la cible affichés) ; elle est fermée ;
  - **envoyée** : sinon, son id est dans le dernier envoi, en cours ou à valider ;
  - **non traitée** : sinon, elle a été envoyée par un envoi validé qui ne l'a pas traitée ; elle redevient répondable avec le repère « envoyée à <run>, non traitée » (D46) ;
  - **ouverte** : sinon.
- **Verrou** (D55) : tant que le dernier envoi est en cours ou à valider, « Envoyer à… » et l'écran de réponse du run d'origine sont grisés, avec le lien vers la cible ; `PUT /api/runs/:id/answers` et `POST /api/runs/:id/answer` rendent 409 `sent`. Continuer reste disponible. Le brouillon de `reponses.json` est gardé tel quel. Après validation, les questions traitées sont exclues de la saisie et de la consigne de réponse ; les autres se répondent comme avant.
- **Serveur et CLI se partagent le verrou** : le serveur pré-contrôle depuis son index (409 `locked` avec l'id de la cible, 409 `refused`, `already-answered`, `no-question`, `questions-changed`) pour répondre vite et griser l'écran. Le CLI fait foi : sous le verrou de la file, l'anti-doublon `questions:<origine>` attrape une cible encore `EN_COURS` (code 4), puis la garde recalcule l'état depuis les fichiers (runs créés après l'origine dont `questionsFrom` la désigne, leurs chaînes par `rootRunId`, `marks.json` de leurs racines) et refuse (code 2) un dernier envoi en cours ou à valider, ou un ensemble de questions ouvertes changé depuis la composition. Un `marks.json` de racine illisible compte comme « sans marque » : le verrou tient.
- **Course de deux envois** : les deux clics passent le pré-contrôle ; le premier CLI qui tient le verrou crée la cible, le second trouve cette cible `EN_COURS` et sort en 4 sans créer de run. Les envois de l'interface passent aussi par `LaunchGate` (429 au-delà de 4 lancements en vol).

### Le serveur

- **Route d'envoi** : `POST /api/runs/:id/send` avec `{ target, expect }` (action cible et empreinte affichée), et rien d'autre. Pré-contrôles ci-dessus, puis lancement par le launcher : nouvelle commande `send-questions`, sans shell, arguments en tableau, valeurs collées à leur option (`run <cible> --questions-from=<id> --expect=<empreinte> --detach --registry <fichier>`). 202 `{ id }`.
- **Détail d'un run** : les actions compatibles (id et libellé, prises au registre), l'aperçu du texte, l'état de chaque question et de chaque envoi, les liens origine ↔ cible.
- **Boîte CR** (D56) : le run le plus récent d'une chaîne cible finie sans marque sur sa racine reste dans la boîte, lu ou non, jusqu'à « Valider » ou « Classer ». Une origine dont le dernier envoi est en cours ou à valider en sort. Après validation ou réouverture, un `A_REPONDRE` d'origine qui garde au moins une question exploitable non traitée revient dans la boîte selon la règle d'ADR-0025 (sans suite ni classement).

### Ce qui reste chez le fournisseur

- L'action cible, sa consigne et son mode révision appartiennent au fournisseur (ADR-0001). Pour AgentPO : une action de révision de spec sur le skill `product-spec`, droits de `product-spec` (D47), étape « Révision de la spec » de son parcours `produit` (D42), qui ne se lance que par « Envoyer à… ». L'OS ne connaît ni son id, ni la spec, ni Jira.
- Les sources émettent le bloc ` ```questions ` avec `ref` (ADR-0025) : la consigne `qa-testabilite` d'AgentQA et `product-refinement-council`, qui le fait déjà par `_skill.md` (D50).

## Conséquences

- Une source ne déclare rien : tout run qui porte des questions exploitables dans `meta.json` peut les envoyer à toute action compatible. Ajouter une cible, c'est déclarer un paramètre `questions` dans un manifeste.
- Non-régression de M5 : un run d'une action sans paramètre `questions` ne passe par aucun code nouveau. Sa consigne, son `system-prompt.md`, son `meta.json` et son `report.md` restent identiques ; les tâches planifiées ne voient aucune différence. Un manifeste qui déclarerait un paramètre `expect` passe en erreur au chargement ; aucun manifeste connu n'en a au 25 novembre 2026 (AgentPO vérifié ; AgentQA, specs-reader et brief-matinal à vérifier avant fusion).
- Le CLI `run`, le worker, le runner, l'index, `MarksStore` et le launcher changent : la PR suit le circuit de #37 (D52), avec revue indépendante avant fusion.
- Le texte des questions vit dans `meta.json` de la cible (64 Ko au plus) : un `meta.json` plus lourd, relu par l'index comme les autres.
- Le CLI lit des `marks.json` sans jamais les écrire : le serveur reste leur seul écrivain.
- Limites acceptées :
  - `ref` est analysé et envoyé dès #30, mais `prompts/_statut.md` ne le documente qu'après le 30 novembre (précision d'ADR-0025) : d'ici là, seules les consignes qui le demandent elles-mêmes l'émettent, et le texte envoyé porte aussi l'action et les paramètres du run d'origine pour retrouver la spec (D49). Préambule complété le 30 novembre 2026 (#123) ;
  - un brouillon modifié après l'envoi n'est pas renvoyé : la cible a reçu celui du moment, et le brouillon d'après ne compte qu'au prochain envoi ;
  - plusieurs envois successifs sont permis, vers la même cible ou des cibles différentes, un à la fois : chaque envoi rouvert peut être suivi d'un autre ; un envoi antérieur rouvert ne se valide plus (`superseded`) ;
  - envoyer plusieurs runs d'origine vers une même cible n'existe pas (hors périmètre de #30) ;
  - les ids déclarés traités sont la parole de l'agent : la validation d'Arnaud est le seul contrôle, et elle porte sur toute la chaîne ;
  - pour une cible `A_VALIDER`, « Refuser » les propositions et « Classer » la révision sont la même marque : refuser les écritures rouvre l'envoi. Pour garder la révision sans ses écritures, la valider sans autoriser ;
  - un envoi dont le `questionsFrom` ou l'empreinte ne se relit plus ne verrouille plus l'origine : la protection repose sur des fichiers que seul un tiers ou un conflit de synchronisation réécrit ;
  - course entre « Envoyer à… » et l'envoi des réponses (écran de réponse, ADR-0025) : les deux pré-contrôles du serveur peuvent passer avant que l'autre lancement n'existe, et une suite qui porte les réponses tourne alors en même temps que la cible. Le CLI `continue` ne peut pas la refuser sans interdire aussi Continuer libre (D55) : il ne distingue pas une consigne de réponses d'une consigne libre. Aucun fichier n'est corrompu (écrivains uniques) ; le travail est fait deux fois. La fenêtre se ferme dès que la cible existe ou que `reponses.json` est marqué envoyé ;
  - une suite d'une cible (Continuer, « Autoriser et continuer ») hérite des paramètres de son parent, donc recopie le texte des questions dans son propre `meta.json` (64 Ko au plus par run de la chaîne) ; le frontmatter de son `report.md` le remplace par « questions d'un autre run ».

## Précisions de la revue (25 et 26 novembre 2026)

- **Contrôle 5 et verrou.** Au contrôle 5, une question « ouverte » exclut seulement celles qu'un envoi validé a traitées. Un dernier envoi en cours ou à valider se juge sous le verrou de la file (contrôle 6) : c'est ce qui donne le code 4 au second envoi d'une course.
- **Clé d'anti-doublon.** `questions:<origine>` est calculée par `linkDuplicateKey` (`src/runs/queue.ts`), comme `continue:<parent>`, pour un run qui porte `questionsFrom` et dont l'action déclare un paramètre `questions`.
- **« Classer » pendant qu'une suite tourne.** Le refus d'une racine de chaîne cible dont un run est `EN_COURS` rend 409 `running` : on classe une révision finie, pas une révision en cours.
- **Envoi écarté.** Une cible dont le `questionsFrom` est rejeté ou dont l'empreinte ne colle plus n'est plus une cible : « Valider la révision » est refusé (409 `not-a-target`) et l'avertissement reste affiché.
- **Origine non finie.** `POST /api/runs/:id/send` sur une origine encore `EN_COURS` rend 409 `not-final`.
- **Revue finale (26 novembre).** La garde du CLI écarte, comme le serveur, un envoi dont l'empreinte ne colle plus. Un envoi dépassé (`superseded`) ne retient pas son run dans la boîte CR. Un `reponses.json` présent mais illisible bloque l'envoi (409 `answers-unreadable`, « Envoi impossible » au CLI) plutôt que de compter comme absent. Le serveur tient un verrou en mémoire par origine entre `send` et l'envoi des réponses (409 `busy`) : la course entre deux requêtes du même serveur est fermée ; celle entre deux processus reste la limite acceptée plus haut.
- **Paramètre `questions` et mode `skill`.** Avec `skill:`, la valeur passe dans `$ARGUMENTS` du skill. Le fournisseur ne place jamais `$ARGUMENTS` d'un skill cible dans une commande exécutée (bloc `!` de Claude Code) : ce texte vient du CR d'un autre agent. Aucun skill d'AgentPO ne le fait au 26 novembre 2026 ; l'OS ne peut pas le vérifier.
