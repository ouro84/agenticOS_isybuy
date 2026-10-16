# Grilling : file d'attente, limite de 3 runs, Stop et anti-doublon (plan 03-02)

Séance du 16 octobre 2026, session autonome. Interrogateur : subagent Opus en effort élevé, qui a lu les ADR et le
code (47 questions, références `fichier:ligne`). Réponses et décisions : session principale. L'ébauche grillée
recommandait un nouvel état `EN_ATTENTE`, un worker qui attend sa place, un verrou dans `os.tmpdir()`, un code 4
pour le doublon et un `stop.request` écrit par le serveur.

Sujets couverts : problème réel, options (statu quo compris), invariants de CLAUDE.md, vision M3 à V1.x,
réversibilité, risques, testabilité. Les décisions structurantes passent dans ADR-0011.

## Erreurs factuelles relevées dans l'ébauche

1. `isFinal` rend final tout statut autre que `EN_COURS` (`src/runs/status.ts:8-10`) : un état `EN_ATTENTE`
   ferait sortir le worker (`worker.ts:23`), la boucle d'attente du CLI (`launch.ts:78`) et `markOrphan`
   (`store.ts:277`), et `exitCodeFor` rendrait 3. La file ne marcherait pas, sans erreur visible.
2. Le pid n'est tenu par le worker que pour l'enfant direct, et seulement avant l'événement `exit`. Le minuteur du
   timeout reste armé pendant les 3 s de grâce des flux (`process.ts:50-58,82-83`) : bug latent, il peut tuer un
   pid libéré.
3. Après un crash du worker, libuv tue l'enfant direct (job « kill on close ») ; ce sont les petits-enfants qui
   survivent, pas l'enfant.
4. La fenêtre de balayage « plus long timeout » ne borne pas l'attente en file : le timeout court depuis le spawn
   du runner.
5. Le pré-contrôle de 03-01 ne voit que `EN_COURS` (`app.ts:445`) et `translateCliExit` rend 503 pour un code
   inconnu (`launcher.ts:114`).
6. Hors ébauche : ADR-0010 annonce une marge de 5 s pour la règle du boot, le code applique 30 s (`store.ts:28`,
   décision de la revue de 02-01). ADR-0011 corrige le texte.

## Questions et réponses

### Problème réel

**Q. La file est-elle utile avant M5, puisque le dashboard est le seul lanceur ?** Oui. Le critère de sortie de M2
la demande (« un 4e run attend en file »), et la palette rend le lancement en rafale trivial : trois agents de
15 min qui tapent Jira et le quota du plan, plus un quatrième lancé par erreur, c'est le cas réel. Surtout, ADR-0002
impose que la limite tienne pour les runs planifiés de M5 : la construire dans le CLI maintenant évite de la
refaire au moment de la bascule.

**Q. Pourquoi 3, et pour tous les runners ?** 3 vient de R7. Tous les runners comptent : c'est la lecture littérale
de R7, et c'est ce qui rend la file testable avec des fixtures. Le risque relevé (une lecture `brief-etat` de
2 min derrière trois agents) est accepté : la carte affiche alors « en file », pas une valeur fausse. Révisable par
une option d'action si le cas gêne (différé).

### Représentation d'un run en file (plus fort enjeu, le moins réversible)

**Q. Nouvel état `EN_ATTENTE`, ou run `EN_COURS` avec un champ ?** Décision : **pas de nouvel état**. Un run en file
est `EN_COURS` avec `pid` présent, `queuedAt` renseigné et `startedAt` à `null`. `startedAt` prend le sens
« démarrage du runner » ; le worker l'écrit quand il obtient sa place. Raisons : `isFinal`, `markOrphan`, la boucle
du CLI, les codes de sortie, `normalizeMeta` et tous les lecteurs qui codent `EN_COURS` restent justes ; ADR-0005
ne change pas ; un champ en trop dans des meta.json synchronisés se retire sans casse, un statut non. Une fonction
`isQueued(meta)` sert à l'affichage (bandeau « En file », position).

**Q. Tout run passe-t-il par la file ?** Non. Le worker regarde la place disponible au démarrage ; s'il y en a une,
il écrit `startedAt` aussitôt (pas de `queuedAt`), sans délai ni affichage « En file ».

**Q. Que deviennent `collectOutputs`, la durée, la règle du boot ?** `collectOutputs` et `durationMs` partent de
`startedAt` (démarrage du runner) : l'attente n'entre ni dans la durée ni dans les fichiers produits. La règle du boot
garde `startedAt ?? createdAt` : un run en file a `createdAt`, donc il devient orphelin après un redémarrage. Le
temps passé en file se lit `startedAt - queuedAt`.

### Où vit la file et comment elle compte

**Q. Pourquoi le worker attend-il, et pas le CLI ou le serveur ?** Le serveur est exclu (ADR-0002). Le CLI ne peut
pas attendre avec `--detach`, qui doit rendre la main. Le worker existe déjà pour chaque run, il est le seul écrivain
de `meta.json`, et son pid rend un run en file détectable comme orphelin par les mécanismes existants. Une file
« sans process » (le worker qui finit lance le suivant) gèle la file au premier crash. Coût accepté : un node
(~35 Mo) par run en file ; l'usage réel (un utilisateur, 4 routines planifiées en M5) reste sous la dizaine.

**Q. Qui compte comme actif ?** Un run local `EN_COURS` avec `startedAt` renseigné et un worker vivant. Un run sans pid
(dans la grâce de 60 s) ne compte pas et n'est pas encore dans la file : il y entre quand son worker écrit son pid.
Une tête de file au worker mort est simplement ignorée : elle ne bloque personne.

**Q. Pid réutilisé : une place perdue jusqu'au reboot ?** Nouvelle règle d'orphelin, appliquée par `markOrphan` :
un run démarré depuis plus que son `timeoutMs` plus 2 min est orphelin quel que soit son pid (le worker vivant l'aurait
déjà tué pour dépassement). La place se libère au plus tard à ce moment. La règle compte aussi pour le décompte des
places : un run au-delà de cette borne n'est plus actif.

**Q. Qui marque orphelin un run en file au worker mort ?** Personne de nouveau. Les workers en attente n'écrivent
jamais le `meta.json` d'un autre run : ils l'ignorent. Le marquage reste aux lecteurs existants (tick du serveur, CLI
qui attend, `agenticos show`), comme le veut ADR-0010.

**Q. Les entrées du journal AgentPO comptent-elles ?** Non. Le CLI ne lit pas le journal, qui disparaît en M5. Pendant
la transition, les routines d'`Invoke-Routine.ps1` peuvent s'ajouter aux 3 : accepté et consigné.

**Q. Famine ?** Un run en file depuis plus de 2 h finit en `TIMEOUT` avec la cause « attente en file au-delà de 2 h »,
écrit par son propre worker. Il apparaît donc comme un échec visible, pas comme un rapport livré en retard.

**Q. Coût du balayage ?** Le worker en attente relit `readdir(runs/)` toutes les secondes et ne lit que les `meta.json`
des dossiers dont l'id (horodaté) a moins de 48 h. Les runs plus anciens encore `EN_COURS` relèvent de la règle
d'orphelin par délai. Le changement d'heure ne décale la fenêtre que d'1 h sur 48.

**Q. Ordre FIFO ?** `createdAt` puis l'id, dans une fonction pure `queueOrder` (`src/runs/queue.ts`) partagée par le
worker (prise de place), le CLI (« position N ») et le serveur (affichage). Une correction NTP de quelques secondes
peut inverser deux runs créés dans la même seconde : accepté.

### Verrou

**Q. Où ?** `%LOCALAPPDATA%\AgenticOS\locks\<empreinte>` (repli sur `os.tmpdir()` hors Windows), hors OneDrive :
même dossier pour le serveur, un terminal et une routine planifiée du même utilisateur. L'empreinte vient du dossier
`runs/` résolu par `realpathSync.native` puis mis en minuscules, pour que deux graphies du même dossier donnent le
même verrou. Les tests ont leur `AGENTICOS_RUNS_DIR`, donc leur verrou.

**Q. Création, péremption, cassage ?** Fichier `queue.lock` créé en `wx` avec `{ pid, at }`. Il est périmé si son
porteur est mort ou s'il a plus de 30 s (une section critique fait au pire deux écritures atomiques de 5 s). Le
cassage renomme le fichier périmé vers un nom unique (une seule tentative de renommage réussit), puis le supprime, puis
retente `wx`. Le CLI abandonne après 20 s (code 1, aucun run créé, message clair), sous le délai de 30 s du serveur.

**Q. `sleepSync` bloque la boucle pendant les écritures : le Stop reste-t-il vivant ?** Il est retardé de quelques
secondes au pire, sous verrou OneDrive. Accepté.

### Stop

**Q. Qui écrit `stop.request` ?** C'est un fichier d'intention à écriture unique : créé en `wx` par une fonction
partagée `requestStop(id, by)`, jamais réécrit. Le serveur l'appelle directement (comme `writeMarks`), la commande
`agenticos stop <id>` aussi. Le premier créateur gagne, un second Stop rend « déjà demandé ». ADR-0010 le prévoyait ;
« le serveur ne lance que le CLI » concerne l'exécution, pas les intentions.

**Q. Stop d'un run dont le worker est mort ?** Le serveur applique d'abord `markOrphan`. Run devenu final : 409 avec
son statut. Sinon il écrit la demande et répond 202.

**Q. Stop avant le runner (pendant la file, avant la vérification du `cwd`) ?** Le worker lit `stop.request` avant
toute chose, puis pendant l'attente : il finit en `ARRETE` sans lancer le runner.

**Q. Pid libéré, kill de l'arbre ?** `runProcess` reçoit un `AbortSignal`. Le kill (Stop comme timeout) ne part que si
l'événement `exit` n'est pas encore arrivé : le minuteur et l'abandon sont désarmés dès `exit` (correction du bug
latent). `taskkill /T /F` a un délai de 10 s et son code est lu. Le worker écrit `ARRETE` quand il a vu `exit`, ou au
bout de 10 s avec la cause « le process ne répondait plus ». Les process hors arbre (COM, navigateur relancé, petits-
enfants réparentés) peuvent survivre : accepté et consigné.

**Q. Course entre Stop, timeout et fin normale ?** `ARRETE` ne s'écrit que si c'est le Stop qui a tué le process. Si
le process est sorti de lui-même avant (claude a rendu son `result`), son issue normale l'emporte et la cause note que
l'arrêt est arrivé trop tard. Un travail fait et payé n'est jamais jeté.

**Q. Que montre le CR d'un run arrêté ?** Qui a demandé l'arrêt et quand, le dernier message de l'agent s'il existe,
le coût s'il est connu, et l'avertissement « le travail a pu être fait en partie : voir le transcript ».

**Q. Délai d'affichage ?** Surveillance toutes les 500 ms, plus la grâce des flux, les écritures et le tick de 2 s :
l'interface affiche « arrêt demandé » et ne parle de worker muet qu'après 30 s.

### Anti-doublon

**Q. Égalité ?** Même `actionId` et mêmes paramètres résolus par `resolveParams` (défauts appliqués, chemins absolus,
comparés sans casse sous Windows), parmi les runs locaux non finaux (en file compris). Le contrôle et `createRun` se
font sous le verrou : deux CLI simultanés ne créent pas deux runs. Une consigne modifiée entre deux lancements ne
change rien : R8 parle de l'action et de ses paramètres.

**Q. Contrat d'un doublon refusé, surtout pour une routine planifiée (plus fort enjeu) ?** Aucun run créé, code de
sortie 4, `Doublon <id>` sur stdout et le message sur stderr. Un doublon n'est pas un échec du travail : le run
original tourne et portera lui-même son issue, son badge et sa notification. Créer un run « refusé » à chaque
chevauchement de routine remplirait la boîte de bruit. Le Planificateur affiche 0x4, lisible, sans alerte.

**Q. Le pré-contrôle du serveur reste-t-il ?** Non. Il est retiré : le CLI fait foi, `translateCliExit` traduit le
code 4 en 409 `{ error, runId }`. Il n'y a plus deux messages 409 qui divergent. Le plafond de 4 lancements en vol
(429) reste.

### Vision long terme

**Q. M3 « Autoriser et continuer » ?** Un run lié est un run : il passe par la file. Sa clé de doublon inclura la
session reprise, pour que deux clics ne lancent pas deux reprises de la même session ; 03-03 porte ce point.
`queue.ts` expose la clé de doublon comme une fonction pour l'étendre sans toucher au verrou.

**Q. M5 ?** Une routine sans `--detach` attend en file comme un run du dashboard ; si elle dépasse 2 h d'attente,
elle sort en code 1 (`TIMEOUT`), visible dans le Planificateur et dans la boîte.

**Q. OneDrive synchronise `runs/` vers un autre PC ?** `createRun` écrit `host` (nom de la machine). Les runs d'une
autre machine ne comptent pas dans les places et `markOrphan` ne les juge pas (un pid étranger ne prouve rien). Les
runs antérieurs, sans `host`, sont réputés locaux.

### Réversibilité et testabilité

**Q. Qu'est-ce qui coûte cher à défaire ?** Le code de sortie 4 (contrat public du CLI) et l'emplacement du verrou :
ADR-0011. Le champ `queuedAt` et le sens de `startedAt` se changent sans migration.

**Q. Tests ?** Constantes injectables par l'environnement (`AGENTICOS_MAX_RUNS`, `AGENTICOS_QUEUE_POLL_MS`,
`AGENTICOS_STOP_POLL_MS`, `AGENTICOS_QUEUE_MAX_WAIT_MS`) ; décompte et ordre dans des fonctions pures testées par
table, avec `isAlive` et `now` injectés ; fixtures qui attendent un fichier « go » plutôt qu'un délai (scénario de
`fake-claude.mjs`), pour des tests de course qui ne dépendent pas de la charge.

## Décisions

| Décision | Portée |
|---|---|
| Pas de nouvel état : un run en file est `EN_COURS` + `queuedAt`, `startedAt` = démarrage du runner | ADR-0011 |
| File portée par le worker, place prise sous verrou, ordre `createdAt` puis id, attente bornée à 2 h (`TIMEOUT`) | ADR-0011 |
| Actifs : runs locaux `EN_COURS` démarrés, worker vivant, dans leur délai + 2 min ; orphelin par délai dépassé | ADR-0011 |
| Verrou `%LOCALAPPDATA%\AgenticOS\locks\<empreinte du dossier runs>`, `wx`, péremption 30 s, cassage par renommage | ADR-0011 |
| Doublon : code 4, `Doublon <id>`, aucun run créé ; pré-contrôle du serveur retiré | ADR-0011 (précise ADR-0009) |
| `stop.request` à écriture unique (`wx`) par `requestStop`, serveur et `agenticos stop` ; `ARRETE` seulement si le Stop a tué | ADR-0011 (précise ADR-0010) |
| Kill seulement avant `exit` (corrige le minuteur du timeout) ; taskkill borné à 10 s, code lu | Plan 03-02 |
| `host` dans `meta.json` ; runs d'une autre machine ni comptés ni jugés | ADR-0011 |
| Marge de la règle du boot : 30 s (texte d'ADR-0010 corrigé) | ADR-0011 |
