# ADR-0030 — To-do Notion : une action fournie, un bloc `todo`, un cache dans le dossier du run

Statut : Acceptée · 25 novembre 2026

Issue #37 (M7), décisions D19 à D33 du grilling du 24 novembre 2026. Précise ADR-0001, ADR-0002, ADR-0003, ADR-0005, ADR-0009, ADR-0010, ADR-0015, ADR-0018, ADR-0021, ADR-0025, ADR-0028 et ADR-0029 sans les remplacer. Plan : `.paul/phases/08-sujets/37-todo-notion-PLAN.md`.

## Contexte

Ce qu'Arnaud a à faire vit dans la base Notion « Roadmap Produit 2026 », pas dans iZy OS. Pour suivre un item comme sujet (ADR-0029), il copie à la main le titre, l'URL Notion et la clé Jira dans `agenticos sujet new`. Il veut voir sa to-do dans le cockpit et en faire un sujet d'un clic.

L'OS n'a pas d'accès direct à Notion : les connecteurs claude.ai ne s'ouvrent que dans un run `claude -p` avec `mcp: claudeai` (ADR-0020). Savoir quelle base lire, avec quel filtre, est un savoir métier qui appartient à AgentPO (ADR-0001). Les contraintes de l'OS restent : un seul chemin d'exécution (ADR-0002, ADR-0009), fichiers = vérité (ADR-0003), un seul écrivain par fichier (ADR-0010), sortie d'agent = donnée non fiable (ADR-0015), rien en dur (ADR-0026), et un run qui ne fournit pas de to-do se comporte exactement comme avant pendant l'observation de M5.

## Décision

### L'action fournie

- **Déclarée par le fournisseur** : AgentPO déclare dans son manifeste une action claude `notion-todo` (cwd AgentPO, `mcp: claudeai`, `model: haiku` au manifeste, ADR-0021) dont la consigne, chez AgentPO, nomme la base, le filtre `Owner` contient « me » (filtre relatif du connecteur, aucun nom ni identifiant de personne nulle part) et l'exclusion du groupe de statut terminé (Done, Annulé, Doublon). Outils autorisés, nommés un par un, lecture seule : `mcp__claude_ai_Notion__notion-query-data-sources` et `mcp__claude_ai_Notion__notion-fetch`.
- **Trouvée par un rôle, jamais par son id** : nouveau champ d'action `fournit`, liste fermée de valeurs, seule valeur `todo`. Le code ne connaît aucun id d'action. Au chargement (R4) : `fournit` sur une action non claude, valeur inconnue, ou paramètre requis sans défaut (le serveur lance l'action sans paramètre) sont des erreurs ; une seconde action `fournit: todo` dans le registre est une erreur qui écarte cette seconde action, avec « déjà fourni par <id> en fichier:ligne ». Aucune action `fournit: todo` : pas d'écran to-do, aucune route n'échoue.

### Le contrat de sortie

- **Bloc ` ```todo `** en fin de compte rendu, JSON `{ "tronque": bool, "items": [{ "titre", "url", "statut", "horizon", "jira" }] }`, 100 items au plus. Au-delà, l'analyseur garde les 100 premiers et force `truncated: true` plutôt que tout refuser. `horizon` vaut `Now`, `Next`, `Later` ou `null` ; `jira` est l'URL Jira de l'item ou `null`.
- **Statut** (ADR-0005) : OK si la base est lue, liste vide comprise ; PARTIEL si la requête signale `has_more` (bloc avec `tronque: true`) ; PANNE si Notion ne répond pas (aucun bloc).
- **Le format du bloc est défini par l'OS**, dans un fragment `prompts/_todo.md` que le runner ajoute au préambule `_statut.md` pour une action `fournit: todo` seulement. Raisons : ADR-0005 et ADR-0025 font du préambule la seule définition du format attendu des agents, et le bloc est lu par un analyseur de l'OS, qui doit évoluer avec lui ; le fragment conditionnel laisse la consigne de tous les autres runs identique à l'octet. La consigne d'AgentPO dit quoi lire et renvoie au bloc « au format défini par l'OS » ; elle ne le redéfinit pas.

### Le cache

- **Écrit par le worker** (ADR-0010 : il est déjà l'écrivain du dossier du run) : à la fin d'un run claude d'une action `fournit: todo` dont l'instantané porte `fournit`, quel que soit le verdict, le worker analyse le message final (même discipline que `questions.ts` : pur, sans exception, un seul bloc, bloc en colonne 0, 256 Ko au plus) et, si le bloc est exploitable, écrit `todo.json` par écriture atomique dans le dossier du run. Bloc absent ou inexploitable : pas de fichier, une ligne `system` au transcript. Le verdict de l'agent n'est jamais modifié.
- **`meta.json` ne change pas** : aucun champ nouveau, même pour un run qui fournit la to-do. Un run sans `fournit` ne passe par aucun code nouveau.
- **Lecture** : le cache courant est le `todo.json` du dernier run OK ou PARTIEL de l'action qui en porte un valide. Le serveur le relit à la demande (signature `stat`), sans état qu'il ne puisse reconstruire ni fichier qu'il écrive (ADR-0003). Le fichier est dans un dossier synchronisé, donc **revalidé** à chaque lecture par le même analyseur (ADR-0015) : titre une ligne de 120 caractères au plus (borne du titre d'un sujet), sans caractère de contrôle ni de format (`p{Cc}` et `p{Cf}` retirés, césure U+00AD et caractères tag compris : même motif que le titre d'un sujet, que le CLI refuse sinon), URL http ou https sans identifiants (`httpUrlProblem`), statut texte court, horizon dans la liste fermée sinon `null`, clé Jira tirée de l'URL au motif `JIRA_KEY_PATTERN` d'ADR-0029 sinon `null`, doublons d'URL retirés.
- **Rétention** (ADR-0028) : `todo.json` n'est ni compressé ni supprimé, comme `report.md` ; la rétention n'a pas à le connaître. Un run dont le dossier a disparu ou dont le `todo.json` est illisible n'est simplement plus candidat : le cache passe au run valide précédent, ou à aucun.
- **Échec visible** : quand le dernier run final de l'action est plus récent que le cache (PANNE, TIMEOUT, ARRETE, ou verdict sans bloc exploitable), l'écran garde la liste et dit « Dernière lecture échouée à HH:MM » avec le lien vers ce CR.

### Les lectures

- **Toujours par `agenticos run`** (ADR-0002, ADR-0009) : le serveur lance l'action par le launcher existant, sans paramètre, comme un clic « Lancer ». Pas de rafraîchissement périodique.
- **Au démarrage du serveur**, une lecture part seulement si le cache a plus de 30 minutes (ou n'existe pas) et qu'aucun run de l'action n'est en cours. Si la lecture du Planificateur (ADR-0018, dossiers `taskFolders`) montre une tâche rattachée à une action par son nom en cours ou qui part dans les 15 minutes, la lecture est reportée une fois, à la fin de ce créneau (minuteur en mémoire, perdu au redémarrage) ; à l'échéance, seules la fraîcheur et l'absence de run en cours sont revérifiées. Planificateur illisible : la lecture part (la file d'ADR-0011 ordonne de toute façon les runs). Une tâche « en cours » compte aussi quand elle est `Queued`, et un départ prévu depuis moins d'une minute est traité comme en cours. Une exception de la lecture reportée est journalisée, jamais levée. **Dernière tentative échouée** depuis moins de 30 minutes (`lastFailure`) : pas de lecture au démarrage, comme pour un cache frais ; « Rafraîchir » reste permis.
- **« Rafraîchir »** est toujours permis ; un run de l'action déjà en cours n'en crée pas un second, la requête rend son id. **Plafond partagé** : « Rafraîchir » et « Suivre » passent par la même porte que `POST /api/runs` (`LaunchGate`, 4 lancements en vol, 429 au-delà) et la même ingestion (un échec qui porte un run est ingéré tout de suite ; un run lancé est attendu dans l'index, sinon signalé dans la santé).

### « Suivre »

- `POST /api/todo/follow` reçoit l'URL de l'item et, s'il y a plusieurs parcours, l'id choisi. Le serveur ne prend que des valeurs **présentes dans le cache courant** (item retrouvé par son URL exacte), jamais celles du corps de la requête. Un seul parcours au registre : choisi d'office ; aucun : refus.
- Il lance `agenticos sujet new` (ADR-0029) en process enfant sans shell, node par son chemin absolu, arguments en tableau, **chaque valeur collée à son option** (`--titre=<titre>`, `--parcours=<id>`, `--notion=<url>`, `--jira=<CLE>`) : `parseArgs` lit alors un titre qui commence par `-` comme une valeur, jamais comme une option. Le CLI revalide tout et reste le seul écrivain de `sujets/` ; le serveur lit l'id créé sur la sortie standard (`Sujet <id>`).
- **Déjà suivie** : un item dont l'URL désigne la même page Notion que le champ `notion` d'un sujet lisible mène à la page de ce sujet au lieu de le recréer. Deux URL désignent la même page si elles portent le même identifiant de page (paramètre `p` de l'URL s'il porte 32 hexadécimaux, ce qui désigne la page ouverte en vue « peek » d'une base ; sinon 32 caractères hexadécimaux en fin de chemin, tirets retirés), sinon si elles sont égales. La table identifiant de page → sujet est construite une fois par vue. Le verrou « création en cours » porte sur cet identifiant (ou sur l'URL sans identifiant) : deux URL d'une même page ne créent pas deux sujets.
- **Slug déjà pris** par un autre sujet (deux items de même titre) : le serveur relance `sujet new` avec `--id=<slug>-2`, puis `-3`, jusqu’à `-9` ; au-delà, refus 409. Le slug suit la règle du CLI (ADR-0029), le suffixe reste dans le motif. **Titre sans slug possible** (emoji seul, CJK, cyrillique) : le serveur impose `--id=notion-<8 premiers hexadécimaux de l'identifiant de page>` (mêmes suffixes `-2` à `-9`) ; sans identifiant de page non plus, un seul essai, le CLI refuse (422).

### L'affichage

- En tête de `/sujets`, section « À faire dans Notion » groupée Now, Next, Later (puis « Sans horizon ») ; sur l'accueil, carte compacte (nombre, items Now, âge de lecture, Rafraîchir) ; palette Ctrl+K : « Rafraîchir la to-do Notion » et une entrée « Suivre : <titre> » par ligne non suivie. États : lecture en cours (liste gardée), dernière lecture échouée (liste gardée, lien CR), cache de plus de 30 minutes (« Lu il y a N min · Rafraîchir » mis en avant). Rien de tout cela sans action `fournit: todo`.
- Le dashboard se met à jour par les événements `run` existants du flux SSE (fin d'un run de l'action) : aucun type d'événement nouveau.

## Conséquences

- **Lecture réussie = silencieuse** (décision du 25 novembre 2026, revue de #37) : un run OK ou PARTIEL d'une action qui porte `provides` n'entre pas dans la boîte CR (`buildInbox`, `/api/inbox`, via `quietTodo` du résumé) et n'émet pas de toast (`notifyRunEnd`) ; la liste affichée en est le compte rendu. PANNE, ECHEC, TIMEOUT et les autres statuts restent visibles comme pour tout run. L'instantané relu ne sert qu'à cet affichage, jamais à une ligne de commande (ADR-0015).
- **Une suite ne fournit pas la to-do** : `buildContinuation` ne transmet jamais `provides` (une suite n'écrit aucun `todo.json`, sa consigne n'a pas le fragment ; `runsOf` écarte déjà les suites du cache).
- Un run d'une action sans `fournit` garde sa consigne, son `meta.json` et son dossier à l'identique : les tâches planifiées de M5 ne voient aucune différence. Seule l'action `notion-todo` produit un `todo.json`.
- Le budget est d'un run Haiku au plus par démarrage du serveur, plus les clics « Rafraîchir ». Une lecture lancée au démarrage passe par la file comme tout run : elle peut retarder de quelques secondes une routine qui démarre pendant son exécution, d'où le report hors créneau.
- La to-do n'est jamais plus fraîche que le dernier run réussi ; l'âge est toujours affiché. Un connecteur Notion coupé (login du poste, ADR-0020) donne des PANNE visibles sur l'écran et dans la santé des connecteurs (#34), la liste précédente restant affichée.
- Le serveur gagne une seconde commande du CLI à lancer (`sujet new`, en plus de `run`, `continue` et `authorize`) : toujours sans shell, arguments en tableau, sortie traduite en réponse HTTP. Le formulaire de création de sujet de #38 passera par le même chemin.
- Un second fournisseur de to-do (Jira, Outlook) devra soit remplacer `notion-todo`, soit amener une décision nouvelle (plusieurs `fournit: todo`, fusion des listes) : la règle « une seule » est voulue pour #37.
- L'identifiant de page Notion sert à reconnaître une ligne déjà suivie ; si Notion change la forme de ses URL, la comparaison retombe sur l'égalité exacte et une ligne suivie peut réapparaître comme non suivie, sans perte de données.
