# ADR-0037 — Sujet créé localement, poussé dans Notion par proposition, rattaché par `sujet lier`

Statut : Acceptée · 26 novembre 2026

Mise à jour du 9 décembre 2026 (#224, D427) : l'écart à ADR-0001 est levé, comme la conséquence « Si AgentPO prend un jour cette action » le prévoyait. `proposer-sujet-notion` et sa consigne vivent dans le manifeste d'AgentPO (`.agenticos/actions.yaml`, `scripts/consignes/proposer-sujet-notion.md`), avec le même id et le même rôle ; `providers/notion-sujets/` et son `include` sont retirés de ce dépôt. L'identifiant de la base n'a plus qu'un dépôt, et un test d'AgentPO vérifie que les deux consignes citent la même source de données. Le code ne change pas : le serveur trouve l'action par `fournit`.

Issue #38 (M7), décisions D145 à D161 du grilling du 26 novembre 2026, et défauts retenus D162 et D163. Précise ADR-0005, ADR-0010, ADR-0015, ADR-0026, ADR-0029, ADR-0030 et ADR-0032 sans les remplacer. Complète la règle « Écrivains » d'ADR-0029. Écart assumé et borné à ADR-0001. Plan : `.paul/phases/08-sujets/38-sujet-local-PLAN.md`.

## Contexte

Un sujet naît aujourd'hui de deux façons : `agenticos sujet new` en ligne de commande (ADR-0029), ou « Suivre » sur une ligne de la to-do Notion (ADR-0030). Dans les deux cas, le travail existe déjà quelque part. Or un sujet peut naître dans iZy OS avant d'exister dans la roadmap Notion : une idée, une demande reçue, un problème vu dans un run. Arnaud veut le créer depuis le cockpit, puis le pousser dans la base de sa to-do sans contourner la règle des écritures externes : rien n'est écrit dans Notion sans son accord.

Ce qui est déjà là :

- `sujet new` crée le dossier et `sujet.yaml` ; le serveur sait le lancer par le launcher, chaque valeur collée à son option (ADR-0030, « Suivre ») ;
- le mécanisme des propositions (ADR-0015) : un agent finit en `A_VALIDER` avec un bloc `propositions`, Arnaud coche, « Autoriser et continuer » relance la session avec les seuls outils cochés, bornés par `proposable_tools` ;
- le champ `fournit` d'une action (ADR-0030), liste fermée, qui fait trouver une action par son rôle et jamais par son id ;
- la reconnaissance d'une même page Notion par son identifiant (`notionPageId`, ADR-0030), qui fait voir une ligne de la to-do comme « déjà suivie ».

Ce qui manque : un formulaire de création, une action qui sait créer un item dans la bonne base, et un moyen d'écrire l'URL de l'item créé dans `sujet.yaml`. Les contraintes restent : coquille neutre (ADR-0001), un seul chemin d'exécution (ADR-0002, ADR-0009), fichiers = vérité (ADR-0003), un seul écrivain par fichier (ADR-0010), sortie d'agent = donnée non fiable (ADR-0015), rien en dur (ADR-0026), et le serveur n'écrit rien dans `sujets/` (ADR-0029, ADR-0032). Pendant l'observation de M5 (jusqu'au 30 novembre), `run`, `continue`, le worker, le runner et les permissions ne changent pas.

## Décision

### La création locale (D145, D146, D159)

- **Où** : bouton « Nouveau sujet » en tête de `/sujets`, qui ouvre un dialogue (Radix) ; entrée « Créer un sujet » de la palette, même dialogue. À la création, le dashboard ouvre la page du sujet.
- **Champs** : titre (requis, une ligne, 120 caractères au plus) ; parcours (choisi d'office s'il n'y en a qu'un au registre, requis sinon) ; clés Jira (0 à 20, motif d'ADR-0029) ; documents `{ titre, url }` (50 au plus, URL http ou https sans identifiants). Pas de champ Notion : un sujet local n'en a pas, son lien viendra du rattachement.
- **`sujet new` gagne `--document`** : `--document=<url>` ou `--document=<titre>|<url>`, répétable, ordre gardé. Le titre est tout ce qui précède le **dernier** `|` : un titre peut contenir `|`, une URL http valide n'en a pas besoin. Mêmes règles qu'à la lecture de `sujet.yaml`. Une valeur fautive est refusée en code 2 avant toute création de dossier.
- **Route** : `POST /api/subjects` avec `{ title, journeyId, jira?, documents? }`, champ inconnu refusé, 128 Ko au plus (50 documents d'une URL de 2 000 caractères et d'un titre de 120 tiennent dans 126 Ko ; une URL sans `|`, le CLI coupe `titre|url` au dernier `|`). Le serveur lance `sujet new` par le launcher et la porte partagée (`LaunchGate`, 429 au-delà de 4 lancements en vol), sans shell, arguments en tableau, chaque valeur collée à son option. Le CLI revalide tout et reste le seul créateur.
- **Identifiant** : le dialogue montre l'id en aperçu lisible, non modifiable, calculé dans le navigateur par une copie de `slugify` et `idCandidates` (aucune route `GET /api/subject-id` : un test compare la copie à l'original). Il suit la règle du slug d'ADR-0029. Id déjà pris : le serveur relance `sujet new` avec `-2`, puis `-3`, jusqu'à `-9` ; au-delà, 409. Titre sans slug possible (emoji seul, écriture non latine, nom de périphérique Windows) : base `sujet-<AAAAMMJJ>` à la date locale, mêmes suffixes. Un verrou en mémoire sur le titre normalisé empêche un double clic de créer `-2`.
- La règle d'ADR-0030 pour « Suivre » (`notion-<8 hexadécimaux>` quand le titre n'a pas de slug) ne change pas : un item suivi a un identifiant de page, un sujet local n'en a pas.

### Le fournisseur de ce dépôt (D147, D154, D156, D157)

- **`providers/notion-sujets/`** : manifeste et consigne, inclus par une ligne du `actions.yaml` racine, à côté de `brief-matinal` et `specs-reader`. Une action, `proposer-sujet-notion` : runner `claude`, `fournit: proposition-notion`, `model: haiku`, `mcp: claudeai`, `timeout: 5m`, `cwd` le dossier du fournisseur.
- **Écart assumé à ADR-0001** (choix d'Arnaud, D147) : savoir dans quelle base Notion créer un item, et avec quelles propriétés, est un savoir métier. Il devrait vivre chez AgentPO. Il vit ici, dans la consigne d'un fournisseur de ce dépôt. L'écart est borné :
  - la base et son statut d'entrée sont nommés **dans la consigne** (la base par l'identifiant de sa source de données), jamais dans `src/` ni dans une clé de configuration (D154) ;
  - un test de garde vérifie qu'aucun fichier de `src/` ne contient le nom du fournisseur, l'id de l'action ni un identifiant de source de données Notion ;
  - le code ne connaît que la forme des URL Notion : `notionPageId` (déjà là, ADR-0030) et l'ensemble des hôtes acceptés par `sujet lier` (`notion.so`, `notion.site` et leurs sous-domaines). C'est de la plomberie, pas un savoir sur une base.
- **Pourquoi l'identifiant est recopié** : l'agent tourne dans le `cwd` de ce fournisseur et ne lit pas `connaissance/` d'AgentPO. La consigne `notion-todo` d'AgentPO porte le même identifiant. Les deux copies se tiennent à la main.
- **Pas de `.claude/settings.json`** dans le dossier du fournisseur : aucune règle `ask` héritée ne peut bloquer l'outil accordé (ADR-0015).

### Le rôle `fournit: proposition-notion` (D160)

- **Liste fermée d'ADR-0030** : `fournit` accepte désormais `todo` et `proposition-notion`. Le code ne connaît toujours aucun id d'action : le serveur cherche l'action qui porte ce rôle.
- **Contrat de paramètres, défini par l'OS** et vérifié au chargement (R4) : action claude ; un paramètre `titre` déclaré ; un paramètre `jira` facultatif ; `titre` et `jira` de type `string` ou `text` ; aucun autre paramètre requis sans défaut. Toute faute écarte l'action avec sa ligne. Le serveur remplit `titre` lui-même, et `jira` seulement si l'action le déclare : un autre paramètre requis le bloquerait. Une action du rôle ne se lance pas depuis le catalogue ni la palette (titre et Jira viennent de `sujet.yaml`) : `POST /api/runs` la refuse en 400, le catalogue la marque `providesProposal`. Ce refus ne touche aucun autre lancement.
- **Une seule action par rôle** : une seconde action `fournit: proposition-notion` est écartée avec « déjà fourni par <id> en fichier:ligne », règle déjà générique d'ADR-0030. Aucune action du rôle : ni bouton, ni entrée de palette, aucune route n'échoue.
- **Le runner et le worker ne changent pas.** Ils ne testent que `todo` (fragment de préambule, cache `todo.json`, lecture silencieuse). Une action `proposition-notion` passe par le chemin d'une action ordinaire : préambule `_statut.md` seul, boîte CR, toast. Son `A_VALIDER` doit être vu.

### La proposition (D148, D153, D158)

- **Déclenchement** : bouton « Proposer dans Notion » sur la page d'un sujet actif sans lien Notion, et entrée de palette. Route `POST /api/subjects/:id/notion/propose`, sans corps utile.
- **Paramètres relus du sujet**, jamais du corps de la requête : `titre` et la première clé `jira` de `sujet.yaml`. Ils passent par `prepareLaunch` et `executeLaunch` existants, avec `subjectId` : validation des paramètres, `--sujet`, anti-doublon d'ADR-0011. Un second clic pendant le run rend 409 avec l'id du run en cours.
- **Lecture seule dans le run** : `allowedTools` nomme `notion-fetch`, `notion-search` et `notion-query-data-sources`. `proposable_tools` ne contient que `mcp__claude_ai_Notion__notion-create-pages`. L'agent lit le schéma de la base et un item existant comme modèle, puis finit en `A_VALIDER` avec un bloc `propositions` d'un seul item. Rien n'est écrit dans Notion avant la décision d'Arnaud.
- **Contenu proposé** : un item dans la base que lit `notion-todo`, au statut d'entrée, horizon vide, `Owner` = « me » (filtre relatif du connecteur, aucun nom de personne), clé Jira si la base a la propriété, corps court au format de l'item modèle, sans texte inventé. Le titre et la clé arrivent en paramètres : la consigne les traite comme des données, pas comme des instructions.
- **Verdicts** (ADR-0005) : `A_VALIDER` avec la proposition ; `PANNE` si Notion ne répond pas ; `PARTIEL` si aucun item modèle n'est lisible (l'agent décrit ce qui manque et ne propose rien).
- **Accord** : « Autoriser et continuer » d'ADR-0015, sans changement. La suite prend `notion-create-pages` du registre (ADR-0022), hérite du sujet (ADR-0029), crée la page et cite son URL dans le CR. La consigne demande de ne citer que la page créée ; c'est une consigne à l'agent, pas un format que l'OS analyse.

### Le refus (D151)

- Le refus est la marque existante : `decision: { outcome: 'refused' }` dans le `marks.json` du run, posée et annulée par les routes `POST` et `DELETE /api/runs/:id/decision`. Aucune route nouvelle.
- Le sujet reste local. Sa page dit « Proposition refusée le … » et offre de nouveau « Proposer dans Notion ». Une nouvelle proposition est un nouveau run racine, qui décide à la place de l'ancien.

### L'état du panneau Notion

- **Calcul pur** (`notionLinkState`), à partir du sujet et des runs de l'action du rôle rattachés au sujet. La racine la plus récente par `createdAt` fixe la chaîne ; les suites « Continuer » et « Autoriser et continuer » de tous les niveaux en font partie (la racine se déduit des `parentRunId`, à défaut de `rootRunId`). **Le run le plus récent de la chaîne décide.**

| Situation | État |
|---|---|
| aucune action du rôle, ou sujet `clos` | `indisponible` |
| valeur `notion` illisible (avertissement « notion ignorée ») | `indisponible`, avec le motif : proposer risquerait un doublon |
| `notion` rempli dans `sujet.yaml`, quel que soit le run | `lie` |
| aucun run | `proposable` |
| dernier run de la chaîne `EN_COURS` | `en-cours` |
| dernier run `A_VALIDER` ou `A_REPONDRE`, sans refus (suite autorisée comprise : ce n'est pas un échec) | `a-decider` |
| dernier run `A_VALIDER` refusé | `proposable`, avec la date du refus |
| dernier run `OK` et suite autorisée `OK` dans la chaîne | `a-rattacher` (sur la suite autorisée la plus récente) |
| dernier run `OK` sans suite autorisée | `proposable` (rien n'a été créé) |
| dernier run fini en `ECHEC`, `TIMEOUT`, `ARRETE`, `PANNE`, `PARTIEL` ou `INCONNU`, chaîne avec une suite autorisée | `proposable`, avec le run en échec, l'avertissement et, s'il y en a une, la candidate (D163) |
| même échec, chaîne sans suite autorisée | `proposable`, avec le run en échec (lecture seule, pas d'avertissement) |

- `GET /api/subjects/:id` gagne `notionLink` (cet état) et `notionItem` (voir « Source primaire »). « Autoriser » reste sur la page du CR ; le panneau y renvoie dans l'état `a-decider`.

### Le rattachement (D149)

- **Candidate, par ordre de confiance (S1).** Le serveur lit d'abord le **résultat de l'outil `mcp__claude_ai_Notion__notion-create-pages`** dans le transcript de la suite autorisée (lecture seule par `readTranscriptLines`, comme `grantedCalls` ; le runner et le worker ne changent pas) : ce que Notion répond n'est pas écrit par l'agent. À défaut de résultat, il cherche les URL du texte du CR, et n'y accepte que `notion.so` et `www.notion.so` (`notion.site` reste réservé à la saisie manuelle). Il écarte toute URL qui n'est pas https, porte des identifiants, n'est pas sur un hôte accepté ou n'a pas d'identifiant de page, retire les doublons de même page (même `notionPageId`) et **toute page déjà présente dans le cache de la to-do** : une page tout juste créée n'y est pas encore, un item existant cité par le CR (le modèle lu, D158) l'est.
- **Exactement une URL candidate** : la page du sujet propose « Rattacher à <item> ». Aucune, ou plusieurs : un champ de saisie, où Arnaud colle l'URL de l'item. Jamais de choix fait à sa place.
- **Aucun format de CR nouveau.** Le serveur ne cherche ni ligne ni bloc : il prend les URL du texte. ADR-0005 et le préambule `_statut.md` ne changent pas. Raison : un bloc défini par l'OS demanderait un fragment de préambule ajouté par le runner, comme `_todo.md` (ADR-0030), donc un changement du runner pendant l'observation de M5. Une consigne qui ne fait citer que la page créée suffit au cas courant ; le champ de saisie couvre le reste.
- **Item à rattacher vu comme suivi (D162)** : tant que le sujet est à l'état `a-rattacher`, ou `proposable` avec la candidate d'une suite en échec (D163), et qu'il a une candidate, la to-do traite l'item dont l'identifiant de page égale celui de la candidate comme suivi par ce sujet. « Suivre » sur cette ligne mène à la page du sujet et ne crée rien. Sans cela, entre la suite et le clic, la to-do montrerait l'item comme non suivi, et « Suivre » créerait un second sujet.
- **Suite en échec (D163)** : une suite autorisée finie en `ECHEC`, `TIMEOUT`, `ARRETE`, `PANNE`, `PARTIEL` ou `INCONNU` a pu créer la page (ADR-0015). Le panneau repasse en `proposable` et affiche « La suite a échoué : vérifie dans Notion qu'aucune page n'a été créée avant de reproposer ». Si le CR de cette suite porte exactement une URL Notion valide, « Rattacher à » est aussi proposé.
- **Le clic d'Arnaud valide.** Le CR est une donnée non fiable (ADR-0015) : une page lue pendant le run peut y avoir glissé une URL. Rien n'est écrit sur la seule foi du CR. Le pire cas est une URL Notion fausse affichée sous « Rattacher à », qu'Arnaud voit avant de cliquer.
- **Route** : `POST /api/subjects/:id/notion/link` avec `{ url }`, état `a-rattacher` requis, ou suite en échec avec une candidate (D163) ; 409 sinon. L'URL, candidate ou tapée, est revalidée par le serveur puis par le CLI. Elle n'arrive dans la ligne de commande que comme valeur collée à `--notion=`, d'un CLI de l'OS qui la revalide ; jamais comme règle d'outil, dossier ou modèle passé à `claude` (ADR-0015). La réponse relit `sujet.yaml` après la sortie du CLI.

### Le nouvel écrivain de `sujet.yaml` : `agenticos sujet lier` (D150)

- **Forme** : `agenticos sujet lier --notion=<url> -- <id>`. Lancée par le serveur par le launcher (nouvelle commande `subject-link`), sans shell, arguments en tableau, valeur collée à son option, `--` avant l'id. Elle passe par `LaunchGate` ; son résultat n'est jamais attendu dans l'index des runs, comme `subject-new` et `subject-mark`.
- **Contrôles, dans l'ordre** (rien d'écrit au premier refus) :
  1. formes : id au motif ; URL de 2000 caractères au plus, http ou https sans identifiants (`httpUrlProblem`), hôte Notion, identifiant de page présent ;
  2. sujet lisible (`readSubject` : lien symbolique, jonction et fichier illisible refusés) ;
  2 bis. juste avant l'écriture (S2), sous le verrou : nouveau `lstat` du dossier et du fichier (ni lien ni jonction) et comparaison du `realpath` du dossier au chemin attendu sous le dossier des sujets ; un remplacement après la lecture ne détourne pas l'écriture ;
  3. sujet `actif` ;
  4. `notion` vide : `sujet lier` ne remplace jamais un lien posé ;
  5. sous le verrou `subjects` d'ADR-0032 (5 s d'attente) : relecture du texte brut de `sujet.yaml`, comparé octet à octet à la lecture d'avant le verrou. S'il a changé (Arnaud l'édite, OneDrive le remplace), refus : le fichier n'est pas fusionné.
- **Écriture** : seule la clé `notion` est remplacée (une valeur vide suivie d'un commentaire, `notion: # à remplir`, reçoit l'URL juste après les deux-points), ou ajoutée si elle manque, par `parseDocument` de `yaml` : commentaires, ordre des clés et autres valeurs gardés. Écriture atomique (`writeTextAtomic`), puis libération du verrou.
- **Sorties** (ADR-0009) : `0` lien écrit, ligne `Sujet <id> lié` sur stdout ; `2` erreur d'usage ou précondition, un refus commençant par « Rattachement impossible : » ; `1` verrou non obtenu ou écriture impossible. Le serveur traduit 0 en 200, 2 en 422 avec le message, 1 en 503.
- **ADR-0029, règle « Écrivains », complétée** : `sujet.yaml` a désormais trois écrivains, chacun avec sa part. `sujet new` le crée ; Arnaud le modifie à la main ; `sujet lier` écrit la seule ligne `notion`, une fois, et refuse si le fichier a bougé. Le serveur et le worker ne l'écrivent toujours jamais. La phrase d'ADR-0032 « `sujet.yaml` par `sujet new` puis Arnaud » se lit avec `sujet lier` en plus. ADR-0010 tient : les écrivains ne se recouvrent pas, et le seul écrivain automatique après la création refuse plutôt que d'écraser une modification.

### « Source primaire » (D152)

- L'issue dit qu'après validation, Notion devient la source primaire du sujet. Cela veut dire trois choses, et rien de plus :
  - **le lien** : `notion` porte l'URL de l'item, affichée dans le bandeau du sujet ;
  - **déjà suivi** : la to-do reconnaît l'item par son identifiant de page (ADR-0030) et mène au sujet au lieu d'en créer un second ;
  - **titre et statut Notion** de l'item affichés sur la page du sujet, lus dans le cache de la to-do (`todo.json`, même identifiant de page, sinon URL égale). Lecture seule : le serveur ne lit jamais Notion lui-même.
- `sujet.yaml` n'est pas resynchronisé : le titre local reste celui de la création. Un item absent du cache (statut terminé, cache ancien, autre propriétaire) n'affiche que le lien.

### Ce qui ne change pas

`run`, `continue`, le worker, le runner (`claude.ts`, `script.ts`), les permissions, `prepareLaunch` et `executeLaunch`, `POST /api/runs` (sauf le refus de l'action du rôle `proposition-notion`, voir plus haut), le préambule `_statut.md`, les formats de `meta.json`, `marks.json`, `sujet.yaml` (le champ `notion` existe depuis ADR-0029) et `etapes.json`. Les empreintes de `test/fixtures/m5/` ne bougent pas ; `git diff origin/main -- src/runs src/runners` reste vide.

## Conséquences

- **Deux copies de l'identifiant de la base** : dans la consigne `notion-todo` d'AgentPO et dans celle de `providers/notion-sujets/`. Aucun contrôle ne les compare. Si la base change et qu'une seule copie suit, la proposition crée l'item ailleurs : le rattachement marche, mais l'item n'apparaît pas dans la to-do, donc ni « déjà suivi », ni titre et statut Notion sur le sujet.
- **L'écart à ADR-0001 est local.** Le code reste neutre ; le savoir métier tient dans une consigne de ce dépôt. Si AgentPO prend un jour cette action, il suffit de la déclarer dans son manifeste avec le même rôle et de retirer l'`include` : le serveur la trouve par `fournit`, sans changement de code.
- **Preuve réelle en deux runs**, accord d'Arnaud avant chaque écriture Notion (D155) : run de proposition (Haiku, lecture seule, `A_VALIDER`, rien écrit) ; suite autorisée (`OK`, une page « [test iZy OS] … » créée, `permission_denials` vide dans le CR) ; rattachement ; Arnaud archive l'item. Une règle `ask` de `~\.claude\settings.json` l'emporte sur tout `--allowedTools` : seul ce run prouve que l'outil accordé passe. Lancement depuis une tâche planifiée ponctuelle (ADR-0020).
- **Coût** : deux runs Haiku par sujet poussé, plus les relances.
- **Item à rattacher sans candidate** : si le résultat de l'outil et le CR de la suite ne donnent pas une seule page (ou si elle est déjà dans la to-do), D162 ne s'applique pas. Jusqu'au rattachement par le champ de saisie, la to-do peut montrer l'item comme non suivi.
- **Doublon après une suite en échec** : l'avertissement de D163 ne vérifie rien lui-même. Une nouvelle proposition faite sans regarder Notion peut créer un second item.
- **Risque résiduel : item piégé lu comme modèle (S3, à décider par Arnaud).** La consigne lit un item existant comme modèle (D158). Un item de la base qui contiendrait des instructions peut influencer l'aperçu que l'agent propose, et l'aperçu est écrit par l'agent. La suite autorisée garde les outils de lecture de l'action (`notion-fetch`, `notion-search`, `notion-query-data-sources`) en plus de `notion-create-pages`. Réduire les outils d'une suite touche `continue` et les permissions : hors périmètre tant que M5 est en observation, à reprendre après le 30 novembre. Atténuation actuelle : Arnaud lit l'aperçu avant « Autoriser et continuer » ; la candidate vient du résultat de l'outil et non du texte du CR ; une page déjà dans la to-do n'est jamais proposée au rattachement.
- **Doublon entre deux sujets de même titre.** L'anti-doublon d'ADR-0011 est celui du CLI, par action et paramètres : deux sujets de même titre portent les mêmes paramètres, donc une proposition lancée pour l'un bloque celle de l'autre (409 avec l'id du run en cours). Corriger cela demande d'inclure le sujet dans la clé de `src/runs/queue.ts`, interdit pendant M5 : accepté, le message dit quel run bloque.
- **Verrou local** : le verrou `subjects` ne protège qu'une machine, et une édition à la main ne le prend pas. La comparaison octet à octet couvre le délai entre la première lecture et le verrou, pas les quelques millisecondes entre la relecture et l'écriture atomique. Limite acceptée avec un seul utilisateur, comme pour `sujet marquer`.
- **Ce qui reste manuel** :
  - changer ou retirer le lien Notion d'un sujet : à la main dans `sujet.yaml`, `sujet lier` refuse un lien déjà posé ;
  - lier un sujet local à un item créé hors iZy OS : à la main, le panneau n'offre le rattachement qu'après une suite autorisée (`OK`, ou en échec avec une candidate) ;
  - archiver ou clore l'item dans Notion, clore le sujet ;
  - mettre à jour le titre local quand celui de Notion change.
- Ce qui change dans le code : `PROVIDES_KINDS` gagne une valeur et `load.ts` un contrat par rôle (`titre` et `jira` en `string` ou `text`) ; `src/server/notion-created.ts` lit le transcript ; `sujet new` gagne `--document` ; `sujet` gagne `lier` ; le launcher gagne `subject-link` ; le serveur gagne les routes de création, de proposition et de rattachement, et deux champs dans le détail d'un sujet ; le web gagne le dialogue « Nouveau sujet », le panneau Notion et deux entrées de palette. Le guide utilisateur, le PRD et l'invariant de `CLAUDE.md` sur `sujets/` sont mis à jour dans le même lot.

## Complément du 27 novembre 2026 (preuve réelle)

La première suite autorisée (run 20261127-085745-proposer-sujet-notion-81c4) a fini en PARTIEL sans rien créer : remplir Owner = me demande l'identifiant de l'utilisateur connecté, lu par mcp__claude_ai_Notion__notion-get-self, absent des allowedTools (permission_denials). L'agent a refusé de créer la page sans Owner et de deviner l'utilisateur. L'action porte désormais cet outil de lecture ; aucun outil d'écriture n'est ajouté, proposable_tools reste notion-create-pages seul.

Complétée par ADR-0044 (pièces jointes, 30 novembre 2026).
